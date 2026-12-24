import bcrypt from "bcrypt";
import { Meeting } from "../models/meetingModel.js";
import { MEETING_CODE_REGEX } from "./meetingCode.js";
import { verifyAccessToken } from "./session.js";
import { verifyGuestPass } from "./guestPass.js";
import { resolveRole, isPrivilegedRole } from "./roles.js";

const idOf = (value) => (value?._id ? value._id.toString() : value?.toString() || null);

/**
 * Task 6.2 — Ordered join checks.
 * Runs in a fixed order on every join so the first failing check always determines the message:
 *   1. Meeting exists
 *   2. Not ended
 *   (Identity: registered user token or valid guest pass when guests are allowed)
 *   3. User not banned
 *   4. Not locked (host & co-hosts bypass)
 *   5. Password correct when required (host & co-hosts bypass)
 *   6. Waiting room handled when on (host & co-hosts bypass)
 */
export const runOrderedJoinChecks = async ({
  code,
  accessToken = null,
  guestPass = null,
  password = "",
  reconnectGraceEntry = null,
  wasAdmitted = false,
}) => {
  const normalizedCode = String(code || "").trim().toLowerCase();
  if (!MEETING_CODE_REGEX.test(normalizedCode)) {
    return { ok: false, code: "INVALID_CODE", message: "Invalid meeting code." };
  }

  // (1) Meeting exists
  const meeting = await Meeting.findOne({ code: normalizedCode })
    .select("+passwordHash code status hostId creatorId hostManuallyTransferred coHostIds coHostGuestIds bannedUserIds bannedGuestIds settings");
  if (!meeting) {
    return { ok: false, code: "NOT_FOUND", message: "Meeting not found" };
  }

  // (2) Not ended
  if (meeting.status === "ended") {
    return { ok: false, code: "MEETING_ENDED", message: "This meeting has ended" };
  }

  // Identity (Task 6.1)
  let userId = null;
  if (accessToken) {
    try {
      const payload = verifyAccessToken(accessToken);
      if (payload?.sub) userId = String(payload.sub);
    } catch {
      // Invalid or expired access token; fall through to guest / reconnect grace check.
    }
  }

  let guest = null;
  if (!userId) {
    // Task 6.5 — A guest already inside whose pass expired mid-meeting can still reconnect within 30s.
    if (reconnectGraceEntry?.guest) {
      guest = reconnectGraceEntry.guest;
    } else {
      if (meeting.settings?.allowGuests === false) {
        return { ok: false, code: "SIGN_IN_REQUIRED", message: "Sign in to join this meeting" };
      }
      guest = verifyGuestPass(guestPass, normalizedCode);
      if (!guest) {
        return {
          ok: false,
          code: "GUEST_PASS_INVALID",
          message: "Your guest pass isn't valid for this meeting. Please enter your name again.",
        };
      }
    }
  }

  const role = resolveRole(meeting, { userId, guestId: guest?.guestId });
  // Task 7.7 — A returning creator who will reclaim host is treated like the host.
  const isReturningCreator = Boolean(
    userId &&
      meeting.creatorId &&
      idOf(meeting.creatorId) === userId &&
      !meeting.hostManuallyTransferred
  );
  const isPrivileged = isPrivilegedRole(role) || isReturningCreator;

  // (3) User not banned (always checked, even on reconnect)
  if (userId && (meeting.bannedUserIds || []).some((id) => idOf(id) === userId)) {
    return {
      ok: false,
      code: "BANNED",
      message: "You are not allowed to join this meeting.",
    };
  }
  if (guest && (meeting.bannedGuestIds || []).includes(guest.guestId)) {
    return {
      ok: false,
      code: "BANNED",
      message: "You are not allowed to join this meeting.",
    };
  }

  // Task 6.5 — Reconnecting within 30s bypasses lock, password, and waiting room.
  if (reconnectGraceEntry) {
    return {
      ok: true,
      status: "admitted",
      meeting,
      userId,
      guest,
      role,
    };
  }

  // (4) Not locked (host and co-hosts bypass)
  if (meeting.settings?.isLocked && !isPrivileged) {
    return { ok: false, code: "MEETING_LOCKED", message: "This meeting is locked" };
  }

  // (5) Password correct when required (host and co-hosts bypass)
  if (meeting.passwordHash && !isPrivileged) {
    const trimmedPassword = typeof password === "string" ? password.trim() : "";
    if (!trimmedPassword) {
      return {
        ok: false,
        code: "PASSWORD_REQUIRED",
        message: "Please enter the meeting password.",
      };
    }
    const matches = await bcrypt.compare(trimmedPassword, meeting.passwordHash);
    if (!matches) {
      return {
        ok: false,
        code: "INCORRECT_PASSWORD",
        message: "Incorrect password.",
      };
    }
  }

  // (6) Waiting room handled when on (host, co-hosts, and already-admitted participants bypass)
  if (meeting.settings?.waitingRoom && !isPrivileged && !wasAdmitted) {
    return {
      ok: true,
      status: "waiting",
      meeting,
      userId,
      guest,
      role,
    };
  }

  return {
    ok: true,
    status: "admitted",
    meeting,
    userId,
    guest,
    role,
  };
};
