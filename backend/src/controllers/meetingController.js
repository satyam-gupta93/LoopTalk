import bcrypt from "bcrypt";
import httpStatus from "http-status";
import { Meeting } from "../models/meetingModel.js";
import { Attendance } from "../models/attendanceModel.js";
import { User } from "../models/userModel.js";
import { generateMeetingCode, MEETING_CODE_REGEX } from "../utils/meetingCode.js";
import { closeAllOpenVisitsForMeeting } from "../utils/attendance.js";
import { endActivePollForMeeting, listEndedPolls } from "../utils/polls.js";
import { archiveQuestions, listSavedQuestions } from "../utils/questions.js";
import { getNotesToSave, getWhiteboardToSave } from "../utils/roomState.js";
import { listSessionNotes, saveSessionNotes } from "../utils/sessionNotes.js";
import { readSessionWhiteboards, saveSessionWhiteboard } from "../utils/sessionWhiteboards.js";
import { signGuestPass, validateGuestName } from "../utils/guestPass.js";
import { resolveRole } from "../utils/roles.js";
import { ACTIONS, assertPermission } from "../utils/permissions.js";
import { recordHostAction } from "../utils/hostActionLog.js";
import {
  encryptMeetingPassword,
  decryptMeetingPassword,
  signPasscodeInviteToken,
} from "../utils/meetingPasswordCrypto.js";
import {
  getActiveParticipantCount,
  getActiveParticipantsSummary,
  cancelEmptyRoomTimer,
  broadcastMeetingEnded,
  broadcastMeetingSettings,
  admitAllWaitingInRoom,
} from "./socketManger.js";

const SETTING_KEYS = [
  "waitingRoom",
  "allowGuests",
  "muteOnEntry",
  "cameraOffOnEntry",
  "allowChat",
  "allowScreenShare",
  "allowSelfUnmute",
  "allowSelfRename",
  "allowReactions",
  "allowQuestions",
  "notesEdit",
  "whiteboardEdit",
  "isLocked",
];

const SETTING_LABELS = {
  waitingRoom: "the waiting room",
  allowGuests: "guests",
  muteOnEntry: "mute on entry",
  cameraOffOnEntry: "camera off on entry",
  allowChat: "chat",
  allowScreenShare: "screen sharing",
  allowSelfUnmute: "participants unmuting themselves",
  allowSelfRename: "participants renaming themselves",
  allowReactions: "reactions",
  allowQuestions: "questions",
  notesEdit: "participants editing notes",
  whiteboardEdit: "participants drawing on the whiteboard",
};

const publicSettings = (settings = {}) =>
  Object.fromEntries(
    SETTING_KEYS.map((key) => [
      key,
      settings[key] === undefined
        ? ["allowGuests", "allowChat", "allowScreenShare", "allowSelfUnmute", "allowSelfRename", "allowReactions", "allowQuestions", "notesEdit", "whiteboardEdit"].includes(key)
        : Boolean(settings[key]),
    ])
  );

const idOf = (value) => (value?._id ? value._id.toString() : value?.toString() || null);

const getMeetingRole = (meeting, userId) => {
  if (!userId) return "participant";
  return resolveRole(meeting, { userId });
};

const MAX_CODE_ATTEMPTS = 5;
const MAX_TITLE_LENGTH = 100;
const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_LENGTH = 32;
const BCRYPT_ROUNDS = 10;

const getClientBaseUrl = () => {
  const firstOrigin = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)[0];
  return (firstOrigin || "http://localhost:5173").replace(/\/+$/, "");
};

const serializeMeeting = (meeting, hasPassword) => ({
  id: meeting._id.toString(),
  code: meeting.code,
  title: meeting.title,
  status: meeting.status,
  hostId: idOf(meeting.hostId),
  coHostIds: (meeting.coHostIds || []).map(idOf),
  hasPassword: Boolean(hasPassword),
  settings: publicSettings(meeting.settings),
  shareUrl: `${getClientBaseUrl()}/${meeting.code}`,
  createdAt: meeting.createdAt,
});

// Tasks 5.1 & 5.2 — Instant meeting creation and create meeting with settings.
// Always issues a unique server-generated code and makes the signed-in creator the host.
export const createMeeting = async (req, res) => {
  try {
    const user = req.user;
    const body = req.body || {};
    const errors = {};

    const defaultTitle = `${user.name || user.username}'s meeting`.slice(0, MAX_TITLE_LENGTH);
    let title = defaultTitle;
    if (body.title !== undefined && body.title !== null) {
      if (typeof body.title !== "string") {
        errors.title = "Title must be text.";
      } else {
        const trimmedTitle = body.title.trim();
        if (trimmedTitle.length > MAX_TITLE_LENGTH) {
          errors.title = `Title must be at most ${MAX_TITLE_LENGTH} characters.`;
        } else if (trimmedTitle.length > 0) {
          title = trimmedTitle;
        }
      }
    }

    let passwordHash = null;
    let passwordEncrypted = null;
    if (body.password !== undefined && body.password !== null && body.password !== "") {
      if (typeof body.password !== "string") {
        errors.password = "Password must be text.";
      } else {
        const trimmedPassword = body.password.trim();
        if (trimmedPassword.length > 0) {
          if (
            trimmedPassword.length < MIN_PASSWORD_LENGTH ||
            trimmedPassword.length > MAX_PASSWORD_LENGTH
          ) {
            errors.password = `Password must be ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters.`;
          } else {
            passwordHash = await bcrypt.hash(trimmedPassword, BCRYPT_ROUNDS);
            passwordEncrypted = encryptMeetingPassword(trimmedPassword);
          }
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Please fix the errors below.",
        errors,
      });
    }

    const rawSettings = body.settings && typeof body.settings === "object" ? body.settings : {};
    const settings = {
      waitingRoom: Boolean(rawSettings.waitingRoom),
      allowGuests: rawSettings.allowGuests === undefined ? true : Boolean(rawSettings.allowGuests),
      muteOnEntry: Boolean(rawSettings.muteOnEntry),
      cameraOffOnEntry: Boolean(rawSettings.cameraOffOnEntry),
    };

    let created = null;
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = generateMeetingCode();
      try {
        created = await Meeting.create({
          code,
          hostId: user._id,
          creatorId: user._id,
          title,
          status: "created",
          settings,
          passwordHash,
          passwordEncrypted,
          // Keep legacy fields populated so existing history queries still see it.
          user_id: user.username,
          meetingCode: code,
        });
        break;
      } catch (err) {
        // Retry only on duplicate code collision.
        if (err?.code === 11000 && err?.keyPattern?.code) {
          continue;
        }
        throw err;
      }
    }

    if (!created) {
      return res.status(httpStatus.SERVICE_UNAVAILABLE).json({
        success: false,
        message: "Could not create a meeting right now. Please try again.",
      });
    }

    return res.status(httpStatus.CREATED).json({
      success: true,
      meeting: serializeMeeting(created, Boolean(passwordHash)),
    });
  } catch (error) {
    console.error("Create meeting error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 5.4 — Meeting preview & pre-join checks.
// Returns public metadata (never reveals password) and blocks invalid, ended, or locked meetings.
export const getMeetingPreview = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        code: "INVALID_CODE",
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode })
      .select("+passwordHash")
      .populate("hostId", "name username avatar");

    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        code: "NOT_FOUND",
        message: "Meeting not found",
      });
    }

    const activeSummary = getActiveParticipantsSummary(meeting.code);
    const activeUserIds = [...new Set(activeSummary.map((p) => p.userId).filter(Boolean))];
    const avatarByUserId = new Map();
    if (activeUserIds.length > 0) {
      const users = await User.find({ _id: { $in: activeUserIds } }).select("avatar").lean();
      for (const u of users) {
        avatarByUserId.set(String(u._id), u.avatar || null);
      }
    }
    const activeParticipants = activeSummary.slice(0, 6).map((p) => ({
      name: p.name,
      avatar: p.userId ? avatarByUserId.get(String(p.userId)) || null : null,
    }));

    const preview = {
      code: meeting.code,
      title: meeting.title || "LoopTalk meeting",
      status: meeting.status,
      hostId: idOf(meeting.hostId),
      coHostIds: (meeting.coHostIds || []).map(idOf),
      // Task 7.7 — The creator regains host on return unless hosting was handed over manually.
      returningCreatorId: meeting.hostManuallyTransferred ? null : idOf(meeting.creatorId),
      settings: publicSettings(meeting.settings),
      host: {
        name: meeting.hostId?.name || meeting.hostId?.username || "Deleted user",
        avatar: meeting.hostId?.avatar || null,
      },
      participantCount: activeSummary.length,
      participants: activeParticipants,
      hasPassword: Boolean(meeting.passwordHash),
      waitingRoom: Boolean(meeting.settings?.waitingRoom),
      allowGuests: meeting.settings?.allowGuests !== false,
      isLocked: Boolean(meeting.settings?.isLocked),
    };

    if (meeting.status === "ended") {
      return res.status(httpStatus.GONE).json({
        success: false,
        code: "MEETING_ENDED",
        message: "This meeting has ended",
        preview,
      });
    }

    if (meeting.settings?.isLocked) {
      return res.status(httpStatus.LOCKED).json({
        success: false,
        code: "MEETING_LOCKED",
        message: "This meeting is locked",
        preview,
      });
    }

    return res.status(httpStatus.OK).json({
      success: true,
      preview,
    });
  } catch (error) {
    console.error("Meeting preview error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 6.1 — Issue a 12-hour guest pass valid only for this meeting, when the host allows guests.
export const issueGuestPass = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        code: "INVALID_CODE",
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("code status settings");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        code: "NOT_FOUND",
        message: "Meeting not found",
      });
    }

    if (meeting.status === "ended") {
      return res.status(httpStatus.GONE).json({
        success: false,
        code: "MEETING_ENDED",
        message: "This meeting has ended",
      });
    }

    if (meeting.settings?.allowGuests === false) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: "GUESTS_NOT_ALLOWED",
        message: "Sign in to join this meeting",
      });
    }

    const { name, error } = validateGuestName(req.body?.displayName);
    if (error) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Please fix the errors below.",
        errors: { displayName: error },
      });
    }

    const pass = signGuestPass({ meetingCode: meeting.code, displayName: name });
    return res.status(httpStatus.CREATED).json({
      success: true,
      guestPass: pass.token,
      displayName: name,
      expiresAt: pass.expiresAt,
    });
  } catch (error) {
    console.error("Issue guest pass error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 5.5 — Host ends a meeting for everyone.
export const endMeeting = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("+passwordHash");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.END_MEETING });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    cancelEmptyRoomTimer(meeting.code);
    meeting.status = "ended";
    meeting.endedAt = new Date();
    meeting.emptySince = null;
    await meeting.save();

    await closeAllOpenVisitsForMeeting(meeting._id, "meeting ended");
    // Tasks 23.3 & 24.3 — The broadcast clears the room, so the notes and whiteboard are read right before it.
    const notes = getNotesToSave(meeting.code);
    const whiteboard = getWhiteboardToSave(meeting.code);
    broadcastMeetingEnded(meeting.code);
    await saveSessionNotes({ meetingId: meeting._id, endedAt: meeting.endedAt, notes });
    await saveSessionWhiteboard({ meetingId: meeting._id, endedAt: meeting.endedAt, whiteboard });
    // Task 20.4 — After the broadcast, when nobody is left inside to launch another poll.
    await endActivePollForMeeting(meeting._id, meeting.endedAt).catch((err) =>
      console.error("Failed to end the active poll:", err)
    );
    recordHostAction({
      meetingCode: meeting.code,
      action: "end-meeting",
      actor: {
        userId: String(req.user._id),
        name: req.user.name || req.user.username || null,
        role: actorRole,
      },
    });

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: serializeMeeting(meeting, Boolean(meeting.passwordHash)),
    });
  } catch (error) {
    console.error("End meeting error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 5.5 — Host restarts an ended meeting using the same code.
export const restartMeeting = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("+passwordHash");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.RESTART_MEETING });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    cancelEmptyRoomTimer(meeting.code);
    // Tasks 20.4 & 21.1 — A poll or question from before the meeting ended must not come back to life.
    if (meeting.status === "ended") {
      await endActivePollForMeeting(meeting._id, meeting.endedAt || new Date());
      await archiveQuestions(meeting._id);
    }
    meeting.status = "created";
    meeting.endedAt = null;
    meeting.emptySince = null;
    await meeting.save();

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: serializeMeeting(meeting, Boolean(meeting.passwordHash)),
    });
  } catch (error) {
    console.error("Restart meeting error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 5.6 — Host and co-hosts change meeting settings; changes are pushed live to everyone inside.
export const updateMeetingSettings = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("+passwordHash");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const role = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole: role, action: ACTIONS.CHANGE_SETTINGS });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    if (meeting.status === "ended") {
      return res.status(httpStatus.GONE).json({
        success: false,
        message: "This meeting has ended",
      });
    }

    const body = req.body || {};
    const incoming = body.settings && typeof body.settings === "object" ? body.settings : {};
    const errors = {};

    for (const [key, value] of Object.entries(incoming)) {
      if (!SETTING_KEYS.includes(key)) {
        errors[key] = "Unknown setting.";
      } else if (typeof value !== "boolean") {
        errors[key] = "Must be on or off.";
      }
    }

    let passwordAction = null;
    let newPasswordHash = null;
    let newPasswordEncrypted = null;
    if (Object.prototype.hasOwnProperty.call(body, "password")) {
      if (body.password === null || body.password === "") {
        if (meeting.passwordHash) passwordAction = "removed";
      } else if (typeof body.password !== "string") {
        errors.password = "Password must be text.";
      } else {
        const trimmed = body.password.trim();
        if (trimmed.length < MIN_PASSWORD_LENGTH || trimmed.length > MAX_PASSWORD_LENGTH) {
          errors.password = `Password must be ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters.`;
        } else {
          passwordAction = meeting.passwordHash ? "changed" : "added";
          newPasswordHash = await bcrypt.hash(trimmed, BCRYPT_ROUNDS);
          newPasswordEncrypted = encryptMeetingPassword(trimmed);
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Please fix the errors below.",
        errors,
      });
    }

    const actor = role === "host" ? "Host" : "Co-host";
    const notices = [];
    const current = publicSettings(meeting.settings);

    for (const [key, value] of Object.entries(incoming)) {
      if (current[key] === value) continue;
      meeting.set(`settings.${key}`, value);
      if (key === "isLocked") {
        notices.push(`${actor} ${value ? "locked" : "unlocked"} the meeting.`);
      } else {
        notices.push(`${actor} ${value ? "enabled" : "disabled"} ${SETTING_LABELS[key]}.`);
      }
    }

    if (passwordAction === "removed") {
      meeting.passwordHash = null;
      meeting.passwordEncrypted = null;
      notices.push(`${actor} removed the meeting password.`);
    } else if (passwordAction) {
      meeting.passwordHash = newPasswordHash;
      meeting.passwordEncrypted = newPasswordEncrypted;
      notices.push(`${actor} ${passwordAction} a meeting password.`);
    }

    if (notices.length > 0) {
      await meeting.save();
    }

    const hasPassword = Boolean(meeting.passwordHash);
    const settings = publicSettings(meeting.settings);

    if (notices.length > 0) {
      broadcastMeetingSettings(meeting.code, { settings, hasPassword, notices });
      const changedSettings = Object.fromEntries(
        Object.entries(incoming).filter(([key, value]) => current[key] !== value)
      );
      recordHostAction({
        meetingCode: meeting.code,
        action: "change-settings",
        actor: {
          userId: String(req.user._id),
          name: req.user.name || req.user.username || null,
          role,
        },
        details: {
          settings: changedSettings,
          ...(passwordAction ? { password: passwordAction } : {}),
        },
      });
      // Task 8.6 — Turning the waiting room off mid-meeting immediately admits everyone currently waiting.
      if (current.waitingRoom === true && settings.waitingRoom === false) {
        admitAllWaitingInRoom(meeting.code);
      }
    }

    return res.status(httpStatus.OK).json({
      success: true,
      notices,
      meeting: serializeMeeting(meeting, hasPassword),
    });
  } catch (error) {
    console.error("Update meeting settings error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 10.2 — Only the host and co-hosts can view the current meeting password.
export const getMeetingPassword = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select(
      "+passwordHash +passwordEncrypted code hostId coHostIds"
    );
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const role = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole: role, action: ACTIONS.CHANGE_SETTINGS });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    const hasPassword = Boolean(meeting.passwordHash);
    const password = hasPassword ? decryptMeetingPassword(meeting.passwordEncrypted) : null;
    const passcodeToken = hasPassword
      ? signPasscodeInviteToken(meeting.code, meeting.passwordHash)
      : null;
    const passcodeLink = passcodeToken
      ? `${getClientBaseUrl()}/${meeting.code}?pwd=${encodeURIComponent(passcodeToken)}`
      : null;

    return res.status(httpStatus.OK).json({
      success: true,
      hasPassword,
      password,
      passcodeLink,
      // A password set before viewing was supported (or under an old secret) can't be shown; set a new one.
      viewable: !hasPassword || password !== null,
    });
  } catch (error) {
    console.error("Get meeting password error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

const ROLE_LABELS = {
  host: "Host",
  cohost: "Co-host",
  participant: "Participant",
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Tasks 5.8 & 5.9 — User's hosted & joined meetings, newest first, with filter, search, and pagination.
export const getMeetingHistory = async (req, res) => {
  try {
    const userId = req.user._id;
    const filter = req.query.filter === "hosted" ? "hosted" : "all";
    const search = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const userAttendances = await Attendance.find({
      userId,
      hiddenByUser: { $ne: true },
    }).select("meetingId totalDurationSec");

    const durationByMeetingId = new Map();
    const attendedMeetingIds = [];
    for (const att of userAttendances) {
      const mId = String(att.meetingId);
      durationByMeetingId.set(mId, Number(att.totalDurationSec) || 0);
      attendedMeetingIds.push(att.meetingId);
    }

    const query = {
      code: { $exists: true, $ne: null },
      hiddenByUserIds: { $ne: userId },
    };

    if (filter === "hosted") {
      query.hostId = userId;
    } else {
      query.$or = [{ hostId: userId }, { _id: { $in: attendedMeetingIds } }];
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      query.$and = [{ $or: [{ title: regex }, { code: regex }] }];
    }

    const total = await Meeting.countDocuments(query);
    const meetings = await Meeting.find(query)
      .populate("hostId", "name username")
      .sort({ startedAt: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const meetingIds = meetings.map((m) => m._id);
    const participantCounts = new Map();
    if (meetingIds.length > 0) {
      const counts = await Attendance.aggregate([
        { $match: { meetingId: { $in: meetingIds } } },
        { $group: { _id: "$meetingId", count: { $sum: 1 } } },
      ]);
      for (const row of counts) {
        participantCounts.set(String(row._id), row.count);
      }
    }

    const baseUrl = getClientBaseUrl();
    const items = meetings.map((meeting) => {
      const mId = meeting._id.toString();
      const roleKey = getMeetingRole(meeting, userId);
      return {
        id: mId,
        code: meeting.code,
        title: meeting.title || "LoopTalk meeting",
        status: meeting.status,
        hostName: meeting.hostId?.name || meeting.hostId?.username || "Deleted user",
        date: meeting.startedAt || meeting.createdAt,
        durationSec: durationByMeetingId.get(mId) || 0,
        role: ROLE_LABELS[roleKey] || "Participant",
        participantCount: participantCounts.get(mId) || 0,
        canRejoin: meeting.status !== "ended",
        shareUrl: `${baseUrl}/${meeting.code}`,
      };
    });

    return res.status(httpStatus.OK).json({
      success: true,
      meetings: items,
      page,
      limit,
      total,
      hasMore: page * limit < total,
    });
  } catch (error) {
    console.error("Get meeting history error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 5.9 — Host-only attendance report for a meeting.
export const getMeetingAttendance = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("_id code title hostId");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.VIEW_ATTENDANCE });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    const records = await Attendance.find({ meetingId: meeting._id }).sort({ createdAt: 1 });
    const attendees = records.map((rec) => ({
      id: rec._id.toString(),
      displayName: rec.displayName,
      role: ROLE_LABELS[rec.role] || (rec.role === "guest" ? "Guest" : "Participant"),
      totalDurationSec: Number(rec.totalDurationSec) || 0,
      visits: (rec.visits || []).map((v) => ({
        joinedAt: v.joinedAt,
        leftAt: v.leftAt,
        durationSec: Number(v.durationSec) || 0,
        leaveReason: v.leaveReason || null,
      })),
    }));

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: {
        code: meeting.code,
        title: meeting.title || "LoopTalk meeting",
      },
      attendees,
    });
  } catch (error) {
    console.error("Get meeting attendance error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 20.4 — Host-only results of the meeting's finished polls.
export const getMeetingPolls = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("_id code title hostId status endedAt");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.VIEW_POLL_HISTORY });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    // Covers meetings that ended before polls were closed along with them.
    if (meeting.status === "ended") await endActivePollForMeeting(meeting._id, meeting.endedAt || new Date());

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: {
        code: meeting.code,
        title: meeting.title || "LoopTalk meeting",
      },
      polls: await listEndedPolls(meeting._id),
    });
  } catch (error) {
    console.error("Get meeting polls error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 21.3 — Host-only list of the questions asked in the meeting.
export const getMeetingQuestions = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("_id code title hostId");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.VIEW_QUESTION_HISTORY });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: {
        code: meeting.code,
        title: meeting.title || "LoopTalk meeting",
      },
      questions: await listSavedQuestions(meeting._id),
    });
  } catch (error) {
    console.error("Get meeting questions error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 23.3 — Host-only notes and agenda, one entry for each time the meeting ended.
export const getMeetingNotes = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("_id code title hostId");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.VIEW_NOTES_HISTORY });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: {
        code: meeting.code,
        title: meeting.title || "LoopTalk meeting",
      },
      sessions: await listSessionNotes(meeting._id),
    });
  } catch (error) {
    console.error("Get meeting notes error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 24.3 — Host-only whiteboard from when the meeting ended. A restarted meeting has several; `?session=` picks one.
export const getMeetingWhiteboard = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("_id code title hostId");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    const actorRole = getMeetingRole(meeting, req.user._id);
    const perm = assertPermission({ actorRole, action: ACTIONS.VIEW_WHITEBOARD_HISTORY });
    if (!perm.allowed) {
      return res.status(httpStatus.FORBIDDEN).json({
        success: false,
        code: perm.code,
        message: perm.message,
      });
    }

    const sessionId = typeof req.query.session === "string" ? req.query.session : "";
    const { sessions, board } = await readSessionWhiteboards(meeting._id, sessionId);
    if (sessionId && !board) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Whiteboard not found",
      });
    }

    return res.status(httpStatus.OK).json({
      success: true,
      meeting: {
        code: meeting.code,
        title: meeting.title || "LoopTalk meeting",
      },
      sessions,
      board,
    });
  } catch (error) {
    console.error("Get meeting whiteboard error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// Task 5.8 — Hide a meeting from the current user's history without affecting anyone else.
export const hideMeetingFromHistory = async (req, res) => {
  try {
    const rawCode = String(req.params.code || "").trim().toLowerCase();
    if (!MEETING_CODE_REGEX.test(rawCode)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Invalid meeting code.",
      });
    }

    const meeting = await Meeting.findOne({ code: rawCode }).select("_id code");
    if (!meeting) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: "Meeting not found",
      });
    }

    await Promise.all([
      Meeting.updateOne(
        { _id: meeting._id },
        { $addToSet: { hiddenByUserIds: req.user._id } }
      ),
      Attendance.updateMany(
        { meetingId: meeting._id, userId: req.user._id },
        { $set: { hiddenByUser: true } }
      ),
    ]);

    return res.status(httpStatus.OK).json({
      success: true,
      code: meeting.code,
    });
  } catch (error) {
    console.error("Hide meeting history error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};
