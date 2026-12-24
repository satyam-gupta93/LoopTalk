import crypto from "crypto";
import jwt from "jsonwebtoken";
import { getAccessSecret } from "./session.js";

export const GUEST_PASS_TTL_SECONDS = 12 * 60 * 60;
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 30;

// Derived from the access-token secret so a guest pass can never be accepted as
// an access token, and vice versa.
const getGuestSecret = () =>
  crypto.createHash("sha256").update(`${getAccessSecret()}:guest-pass`).digest("hex");

const ROLE_WORDS = "host|co[\\s-]?host|cohost|moderator|admin|administrator|organi[sz]er|owner";
const IMPERSONATION_PATTERNS = [
  new RegExp(`[\\(\\[\\{<]\\s*(${ROLE_WORDS})\\s*[\\)\\]\\}>]`, "i"),
  new RegExp(`(^|\\s|-|\\|)(${ROLE_WORDS})\\s*:`, "i"),
  new RegExp(`(-|\\||,)\\s*(${ROLE_WORDS})\\s*$`, "i"),
  new RegExp(`^\\s*(${ROLE_WORDS})\\s*$`, "i"),
];

// Returns { name } when valid, or { error } with a user-facing message.
export const validateGuestName = (rawName) => {
  if (typeof rawName !== "string") {
    return { error: "Please enter a display name." };
  }
  const name = rawName.replace(/\s+/g, " ").trim();
  if (!name) {
    return { error: "Please enter a display name." };
  }
  if (name.length < MIN_NAME_LENGTH || name.length > MAX_NAME_LENGTH) {
    return { error: `Display name must be ${MIN_NAME_LENGTH}–${MAX_NAME_LENGTH} characters.` };
  }
  if (IMPERSONATION_PATTERNS.some((pattern) => pattern.test(name))) {
    return { error: "Display name can't include labels like \"(Host)\"." };
  }
  return { name };
};

export const signGuestPass = ({ meetingCode, displayName }) => {
  const guestId = crypto.randomUUID();
  const token = jwt.sign(
    { typ: "guest", mc: meetingCode, gid: guestId, name: displayName },
    getGuestSecret(),
    { expiresIn: GUEST_PASS_TTL_SECONDS }
  );
  return {
    token,
    guestId,
    expiresAt: new Date(Date.now() + GUEST_PASS_TTL_SECONDS * 1000).toISOString(),
  };
};

// Returns the guest identity only when the pass is valid AND issued for this meeting.
export const verifyGuestPass = (token, meetingCode) => {
  if (!token || !meetingCode) return null;
  try {
    const payload = jwt.verify(token, getGuestSecret());
    if (payload.typ !== "guest" || payload.mc !== String(meetingCode).toLowerCase()) {
      return null;
    }
    return { guestId: payload.gid, displayName: payload.name };
  } catch {
    return null;
  }
};
