import crypto from "crypto";
import { getAccessSecret } from "./session.js";

// Task 10.2 — The bcrypt hash checks joins; this reversible copy lets host & co-hosts view the password.
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

const getKey = () =>
  crypto
    .createHash("sha256")
    .update(`meeting-password:${process.env.MEETING_PASSWORD_SECRET || getAccessSecret()}`)
    .digest();

export const encryptMeetingPassword = (plain) => {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString("base64")).join(".");
};

// Returns null when the value can't be decrypted (e.g. the secret changed since it was stored).
export const decryptMeetingPassword = (stored) => {
  if (!stored || typeof stored !== "string") return null;
  try {
    const [ivB64, tagB64, dataB64] = stored.split(".");
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
};

// Task 10.5 — URL-safe HMAC token bound to (meetingCode, currentPasswordHash).
// Changing the password changes passwordHash, immediately invalidating all old links.
export const signPasscodeInviteToken = (code, passwordHash) => {
  if (!code || !passwordHash) return null;
  return crypto
    .createHmac("sha256", getKey())
    .update(`invite-pwd:${String(code).toLowerCase()}:${passwordHash}`)
    .digest("base64url");
};

export const verifyPasscodeInviteToken = (token, code, currentPasswordHash) => {
  if (!token || typeof token !== "string" || !code || !currentPasswordHash) return false;
  const expected = signPasscodeInviteToken(code, currentPasswordHash);
  if (!expected) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};
