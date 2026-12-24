import { Attendance } from "../models/attendanceModel.js";
import { Meeting } from "../models/meetingModel.js";

const RECONNECT_MERGE_WINDOW_MS = 30 * 1000;

const computeTotalDurationSec = (visits) =>
  visits.reduce((sum, visit) => sum + (Number(visit.durationSec) || 0), 0);

const resolveRole = (meeting, userId) => {
  if (!userId) return "guest";
  const id = String(userId);
  if (meeting.hostId && String(meeting.hostId) === id) return "host";
  if ((meeting.coHostIds || []).some((coHostId) => String(coHostId) === id)) return "cohost";
  return "participant";
};

// Task 5.7 — Record a participant joining a meeting.
// Reconnecting within 30 seconds of a connection drop merges into the same visit.
export const recordJoin = async ({ code, userId = null, displayName = "Anonymous" }) => {
  if (!code) return null;
  const normalizedCode = String(code).trim().toLowerCase();
  const meeting = await Meeting.findOne({ code: normalizedCode }).select("code hostId coHostIds");
  if (!meeting) return null;

  const cleanName = String(displayName || "Anonymous").trim() || "Anonymous";
  const participantKey = userId
    ? `user:${String(userId)}`
    : `guest:${cleanName.toLowerCase()}`;
  const role = resolveRole(meeting, userId);
  const now = new Date();

  let attendance = await Attendance.findOne({
    meetingId: meeting._id,
    participantKey,
  });

  if (!attendance) {
    attendance = await Attendance.create({
      meetingId: meeting._id,
      meetingCode: meeting.code,
      userId: userId || null,
      participantKey,
      displayName: cleanName,
      role,
      visits: [{ joinedAt: now, leftAt: null, durationSec: 0, leaveReason: null }],
      totalDurationSec: 0,
    });
    return { meetingId: meeting._id, participantKey };
  }

  attendance.displayName = cleanName;
  attendance.role = role;

  const lastVisit = attendance.visits[attendance.visits.length - 1];
  if (lastVisit && lastVisit.leftAt === null) {
    // Already has an open visit; keep it open.
    await attendance.save();
    return { meetingId: meeting._id, participantKey };
  }

  const canMergeReconnect =
    lastVisit &&
    lastVisit.leftAt !== null &&
    lastVisit.leaveReason === "connection lost" &&
    now.getTime() - new Date(lastVisit.leftAt).getTime() <= RECONNECT_MERGE_WINDOW_MS;

  if (canMergeReconnect) {
    lastVisit.leftAt = null;
    lastVisit.durationSec = 0;
    lastVisit.leaveReason = null;
  } else {
    attendance.visits.push({
      joinedAt: now,
      leftAt: null,
      durationSec: 0,
      leaveReason: null,
    });
  }

  attendance.totalDurationSec = computeTotalDurationSec(attendance.visits);
  await attendance.save();
  return { meetingId: meeting._id, participantKey };
};

// Task 5.7 — Record a participant leaving a meeting with the leave reason.
export const recordLeave = async ({
  meetingId,
  participantKey,
  leaveReason = "connection lost",
}) => {
  if (!meetingId || !participantKey) return;
  const attendance = await Attendance.findOne({ meetingId, participantKey });
  if (!attendance) return;

  const now = new Date();
  let updated = false;
  for (let i = attendance.visits.length - 1; i >= 0; i -= 1) {
    const visit = attendance.visits[i];
    if (visit.leftAt === null) {
      visit.leftAt = now;
      visit.durationSec = Math.max(
        0,
        Math.round((now.getTime() - new Date(visit.joinedAt).getTime()) / 1000)
      );
      visit.leaveReason = leaveReason;
      updated = true;
      break;
    }
  }

  if (!updated) return;
  attendance.totalDurationSec = computeTotalDurationSec(attendance.visits);
  await attendance.save();
};

// Close any still-open visits when the host ends the meeting for everyone.
export const closeAllOpenVisitsForMeeting = async (
  meetingId,
  leaveReason = "meeting ended"
) => {
  if (!meetingId) return;
  const openAttendances = await Attendance.find({
    meetingId,
    "visits.leftAt": null,
  });

  const now = new Date();
  for (const attendance of openAttendances) {
    let changed = false;
    for (const visit of attendance.visits) {
      if (visit.leftAt === null) {
        visit.leftAt = now;
        visit.durationSec = Math.max(
          0,
          Math.round((now.getTime() - new Date(visit.joinedAt).getTime()) / 1000)
        );
        visit.leaveReason = leaveReason;
        changed = true;
      }
    }
    if (changed) {
      attendance.totalDurationSec = computeTotalDurationSec(attendance.visits);
      await attendance.save();
    }
  }
};
