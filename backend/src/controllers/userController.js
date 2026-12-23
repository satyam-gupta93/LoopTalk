import { User } from "../models/userModel.js";
import { Meeting } from "../models/meetingModel.js";
import { RetiredSessionToken, Session } from "../models/sessionModel.js";
import { LoginAttempt } from "../models/loginAttemptModel.js";
import { VerificationToken } from "../models/verificationTokenModel.js";
import { PasswordResetToken } from "../models/passwordResetTokenModel.js";
import crypto from "crypto";
import httpStatus from "http-status";
import bcrypt from "bcrypt";
import {
  buildResetPasswordUrl,
  buildVerifyEmailUrl,
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "../utils/email.js";
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  createSession,
  findActiveSessionByToken,
  findRetiredToken,
  findSessionInRotationGrace,
  hashToken,
  publicUser,
  revokeAllUserSessions,
  rotateSession,
  sessionResponse,
  setSessionCookie,
} from "../utils/session.js";

// Common passwords that are never acceptable at sign-up (Task 1.1).
// Compared case-insensitively against the exact password entered.
const COMMON_PASSWORDS = new Set([
  "password", "password1", "password123", "passw0rd", "p@ssw0rd",
  "123456", "1234567", "12345678", "123456789", "1234567890", "12345",
  "123123", "111111", "11111111", "000000", "654321", "987654321",
  "qwerty", "qwerty123", "qwertyuiop", "1q2w3e4r", "1qaz2wsx",
  "abc123", "abcd1234", "iloveyou", "iloveyou1", "football", "football1",
  "baseball", "monkey", "dragon", "letmein", "admin123", "welcome1",
  "welcome123", "login123", "user123", "test1234", "hello123",
  "sunshine", "master123", "shadow123", "superman", "batman123",
  "charlie1", "thomas1", "computer1", "michelle1", "jessica1",
  "pepper123", "1111111", "123qwe", "qazwsx123", "zxcvbnm1",
]);

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Password rules shared by sign-up (Task 1.1) and password reset (Task 2.6).
const getPasswordError = (password, username) => {
  if (!password) return "Password is required";
  if (password.length < 8 || password.length > 128) return "Password must be 8 to 128 characters";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include at least one letter and one number";
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return "Password is too common. Choose a less common password.";
  }
  if (username && password.toLowerCase() === username.toLowerCase()) {
    return "Password must not be the same as your username";
  }
  return null;
};

// Task 2.1: uniform sign-in failure message and cost-10 dummy hash so
// non-existent accounts take the same time as wrong-password checks.
const INVALID_CREDENTIALS_MESSAGE = "Invalid username or password.";
const DUMMY_PASSWORD_HASH = "$2b$10$CwTycUXWue0Thq9StjUM0uJ8K7p0kG8p0kG8p0kG8p0kG8p0kG8p0";

// Task 2.2: 5 failed attempts within 15 minutes locks sign-in for 15 minutes.
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

// Task 2.3: verification email resend cooldown (1 minute) and token lifetime (24h).
const VERIFY_RESEND_COOLDOWN_MS = 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

// Task 2.5: password reset resend cooldown (1 minute) and token lifetime (30 min).
const RESET_RESEND_COOLDOWN_MS = 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const FORGOT_PASSWORD_MESSAGE =
  "If an account exists for this email, we've sent a reset link.";
// Tracks cooldown per normalized email so non-existent emails follow the exact
// same 1-minute rule without revealing account existence.
const resetCooldownByEmail = new Map();

const issueVerificationEmail = async (user, { enforceCooldown = true } = {}) => {
  if (!user?.email) {
    return { sent: false, reason: "no-email" };
  }

  const now = Date.now();
  if (enforceCooldown) {
    const latest = await VerificationToken.findOne({ userId: user._id })
      .sort({ createdAt: -1 });
    if (latest) {
      const elapsed = now - latest.createdAt.getTime();
      if (elapsed < VERIFY_RESEND_COOLDOWN_MS) {
        return {
          sent: false,
          rateLimited: true,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((VERIFY_RESEND_COOLDOWN_MS - elapsed) / 1000)
          ),
        };
      }
    }
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  await VerificationToken.create({
    userId: user._id,
    email: user.email,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(now + VERIFY_TOKEN_TTL_MS),
  });

  await sendVerificationEmail({
    to: user.email,
    name: user.name,
    verifyUrl: buildVerifyEmailUrl(rawToken),
  });

  return { sent: true, retryAfterSeconds: Math.ceil(VERIFY_RESEND_COOLDOWN_MS / 1000) };
};

const formatCountdown = (seconds) => {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

const recordFailedAttempt = async (key, userId, now) => {
  const cutoff = now.getTime() - LOCKOUT_WINDOW_MS;
  const existing = await LoginAttempt.findOne({ key });
  const recentAttempts = (existing?.attempts || []).filter(
    (ts) => ts.getTime() > cutoff
  );
  recentAttempts.push(now);

  const lockedUntil =
    recentAttempts.length >= MAX_FAILED_ATTEMPTS
      ? new Date(now.getTime() + LOCKOUT_DURATION_MS)
      : null;

  const expiresAt = new Date(
    Math.max(
      now.getTime() + LOCKOUT_WINDOW_MS,
      lockedUntil ? lockedUntil.getTime() : 0
    ) + 5 * 60 * 1000
  );

  await LoginAttempt.findOneAndUpdate(
    { key },
    {
      $set: {
        userId: userId || existing?.userId || null,
        attempts: recentAttempts,
        lockedUntil,
        expiresAt,
      },
    },
    { upsert: true }
  );
};

// REGISTER (Task 1.1: sign-up form and account creation)
const register = async (req, res) => {
  const { name: rawName, username: rawUsername, email: rawEmail, password: rawPassword } =
    req.body || {};

  // Trim name/username/email (password is kept exactly as entered).
  // Emails are stored and compared in lowercase.
  const name = typeof rawName === "string" ? rawName.trim() : "";
  const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";

  const errors = {};

  if (!name) {
    errors.name = "Full name is required";
  } else if (name.length < 2 || name.length > 50) {
    errors.name = "Full name must be 2 to 50 characters";
  }

  if (!username) {
    errors.username = "Username is required";
  } else if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
    errors.username = "Username must be 3 to 30 characters (letters, numbers, and underscores only)";
  }

  if (!email) {
    errors.email = "Email is required";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address";
  }

  const passwordError = getPasswordError(password, username);
  if (passwordError) {
    errors.password = passwordError;
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    // Username uniqueness is case-insensitive; email is stored lowercase.
    const duplicateErrors = {};

    const existingUsername = await User.findOne({
      username: new RegExp(`^${escapeRegExp(username)}$`, "i"),
    });
    if (existingUsername) {
      duplicateErrors.username = "Username already taken";
    }

    const existingEmail = await User.findOne({ email });
    if (existingEmail) {
      duplicateErrors.email = "Email already registered";
    }

    if (Object.keys(duplicateErrors).length > 0) {
      return res.status(httpStatus.CONFLICT).json({
        success: false,
        message: "Please fix the errors below",
        errors: duplicateErrors,
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new User({
      name,
      username,
      email,
      password: hashedPassword,
    });

    await newUser.save();

    // Task 2.3: send verification email right after sign-up.
    try {
      await issueVerificationEmail(newUser, { enforceCooldown: false });
    } catch (emailErr) {
      console.error("Initial verification email failed:", emailErr);
    }

    // A new account starts a remembered session, like the default sign-in.
    const { session, sessionToken } = await createSession(newUser, { rememberMe: true, req });
    setSessionCookie(res, sessionToken, true);

    return res.status(httpStatus.CREATED).json({
      success: true,
      message: "Account created successfully",
      ...sessionResponse(newUser, session),
    });
  } catch (error) {
    // Race-safe duplicate handling (another request registered first).
    if (error && error.code === 11000 && error.keyPattern) {
      const duplicateErrors = {};
      if (error.keyPattern.username) duplicateErrors.username = "Username already taken";
      if (error.keyPattern.email) duplicateErrors.email = "Email already registered";
      if (Object.keys(duplicateErrors).length > 0) {
        return res.status(httpStatus.CONFLICT).json({
          success: false,
          message: "Please fix the errors below",
          errors: duplicateErrors,
        });
      }
    }

    console.error("Register error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// LOGIN (Task 1.2: sign-in with username or email and "Remember me")
const login = async (req, res) => {
  const { identifier: rawIdentifier, username: rawUsername, password: rawPassword, rememberMe = true } =
    req.body || {};

  // Accept either `identifier` or legacy `username` field.
  const rawInput = rawIdentifier !== undefined ? rawIdentifier : rawUsername;
  const identifier = typeof rawInput === "string" ? rawInput.trim() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";

  const errors = {};
  if (!identifier) {
    errors.identifier = "Username or email is required";
  }
  if (!password) {
    errors.password = "Password is required";
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    const query = identifier.includes("@")
      ? { email: identifier.toLowerCase() }
      : { username: new RegExp(`^${escapeRegExp(identifier)}$`, "i") };

    const user = await User.findOne(query);
    const now = new Date();
    const idKey = `id:${identifier.toLowerCase()}`;
    const keys = user ? [idKey, `uid:${user._id}`] : [idKey];

    // Check active lockout before verifying password so the 6th attempt is
    // blocked even with the correct password (Task 2.2).
    const activeLocks = await LoginAttempt.find({
      key: { $in: keys },
      lockedUntil: { $gt: now },
    });
    if (activeLocks.length > 0) {
      const latestLock = activeLocks.reduce((max, rec) =>
        rec.lockedUntil > max ? rec.lockedUntil : max,
        activeLocks[0].lockedUntil
      );
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((latestLock.getTime() - now.getTime()) / 1000)
      );
      return res.status(httpStatus.TOO_MANY_REQUESTS).json({
        success: false,
        code: "LOGIN_LOCKED",
        retryAfterSeconds,
        lockedUntil: latestLock.toISOString(),
        message: `Too many attempts. Try again in ${formatCountdown(retryAfterSeconds)}`,
      });
    }

    // Always run bcrypt.compare (using a dummy hash if no account exists or
    // has no password) so response timing cannot reveal whether an account exists.
    const hashToCompare = user?.password || DUMMY_PASSWORD_HASH;
    const isMatch = await bcrypt.compare(password, hashToCompare);

    if (!user || !user.password || !isMatch) {
      await Promise.all(keys.map((key) => recordFailedAttempt(key, user?._id || null, now)));
      return res.status(httpStatus.UNAUTHORIZED).json({
        success: false,
        message: INVALID_CREDENTIALS_MESSAGE,
      });
    }

    // Successful sign-in resets the failure count for this account.
    await LoginAttempt.deleteMany({
      $or: [{ key: { $in: keys } }, { userId: user._id }],
    });

    const remember = rememberMe !== false;
    const { session, sessionToken } = await createSession(user, { rememberMe: remember, req });
    setSessionCookie(res, sessionToken, remember);

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Login successful",
      ...sessionResponse(user, session),
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

const sessionEnded = (res, code = "SESSION_ENDED") => {
  clearSessionCookie(res);
  return res.status(httpStatus.UNAUTHORIZED).json({
    success: false,
    code,
    message: code === "SESSION_REUSED"
      ? "For your security, you've been signed out. Please sign in again."
      : "Please sign in to continue.",
  });
};

// REFRESH (Task 1.3 silent renewal; Task 1.7 token rotation and reuse detection)
// Every renewal swaps the session token for a new one. A token that was
// already swapped out showing up again means the cookie was copied, so every
// session of that user is ended.
const refreshSession = async (req, res) => {
  try {
    const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!sessionToken) return sessionEnded(res);

    const session = await Session.findOne({ tokenHash: hashToken(sessionToken) });
    if (session) {
      if (session.revokedAt || session.expiresAt <= new Date()) {
        return sessionEnded(res, session.revokedReason === "reuse" ? "SESSION_REUSED" : "SESSION_ENDED");
      }
      const user = await User.findById(session.userId);
      if (!user) return sessionEnded(res);

      const newToken = await rotateSession(session);
      // Null means a concurrent renewal already rotated it and set the cookie.
      if (newToken) setSessionCookie(res, newToken, session.rememberMe);

      return res.status(httpStatus.OK).json({
        success: true,
        ...sessionResponse(user, session),
      });
    }

    const graceSession = await findSessionInRotationGrace(sessionToken);
    if (graceSession) {
      const user = await User.findById(graceSession.userId);
      if (!user) return sessionEnded(res);
      return res.status(httpStatus.OK).json({
        success: true,
        ...sessionResponse(user, graceSession),
      });
    }

    const retired = await findRetiredToken(sessionToken);
    if (retired) {
      console.warn(`Session token reuse detected for user ${retired.userId}; ending all sessions.`);
      await revokeAllUserSessions(retired.userId, "reuse");
      return sessionEnded(res, "SESSION_REUSED");
    }

    return sessionEnded(res);
  } catch (error) {
    console.error("Refresh error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

const getMe = async (req, res) =>
  res.status(httpStatus.OK).json({ success: true, user: publicUser(req.user) });

// RESEND VERIFICATION EMAIL (Task 2.3: allowed at most once per minute)
const resendVerification = async (req, res) => {
  try {
    if (req.user.emailVerified) {
      return res.status(httpStatus.OK).json({
        success: true,
        alreadyVerified: true,
        message: "Your email is already verified.",
      });
    }

    const result = await issueVerificationEmail(req.user, { enforceCooldown: true });
    if (result.rateLimited) {
      return res.status(httpStatus.TOO_MANY_REQUESTS).json({
        success: false,
        code: "RESEND_COOLDOWN",
        retryAfterSeconds: result.retryAfterSeconds,
        message: `Please wait ${result.retryAfterSeconds}s before requesting another email.`,
      });
    }

    return res.status(httpStatus.OK).json({
      success: true,
      retryAfterSeconds: result.retryAfterSeconds,
      message: "Verification email sent. Please check your inbox.",
    });
  } catch (error) {
    console.error("Resend verification error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// VERIFY EMAIL (Task 2.4: one-time link completion, never switches active session)
const verifyEmail = async (req, res) => {
  const { token } = req.body || {};
  if (typeof token !== "string" || !token.trim()) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      code: "INVALID_TOKEN",
      message: "This link has expired or was already used",
    });
  }

  try {
    const now = new Date();
    const record = await VerificationToken.findOneAndUpdate(
      { tokenHash: hashToken(token.trim()), usedAt: null, expiresAt: { $gt: now } },
      { $set: { usedAt: now } },
      { new: true }
    );

    if (!record) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        code: "INVALID_TOKEN",
        message: "This link has expired or was already used",
      });
    }

    const user = await User.findById(record.userId);
    if (!user) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        code: "INVALID_TOKEN",
        message: "This link has expired or was already used",
      });
    }

    // Task 4.3: if this token is for a pending email change, verify uniqueness
    // and switch the active email now.
    const isEmailChange = record.email && record.email !== user.email;
    if (isEmailChange) {
      if (user.pendingEmail !== record.email) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          code: "INVALID_TOKEN",
          message: "This link has expired or was already used",
        });
      }
      const taken = await User.exists({
        _id: { $ne: user._id },
        email: record.email,
      });
      if (taken) {
        return res.status(httpStatus.CONFLICT).json({
          success: false,
          message: "An account with this email already exists.",
        });
      }
      user.email = record.email;
      user.pendingEmail = null;
    }

    user.emailVerified = true;
    await user.save();

    return res.status(httpStatus.OK).json({
      success: true,
      verifiedUserId: String(user._id),
      email: user.email,
      message: isEmailChange
        ? "Email address updated and verified."
        : "Email verified successfully.",
    });
  } catch (error) {
    console.error("Verify email error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// FORGOT PASSWORD (Task 2.5: uniform response, 1-minute resend cooldown)
const forgotPassword = async (req, res) => {
  const { email: rawEmail } = req.body || {};
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";

  if (!email) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors: { email: "Email is required" },
    });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors: { email: "Enter a valid email address" },
    });
  }

  const now = Date.now();
  const lastSentAt = resetCooldownByEmail.get(email) || 0;
  const elapsed = now - lastSentAt;
  if (elapsed < RESET_RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((RESET_RESEND_COOLDOWN_MS - elapsed) / 1000)
    );
    return res.status(httpStatus.TOO_MANY_REQUESTS).json({
      success: false,
      code: "RESEND_COOLDOWN",
      retryAfterSeconds,
      message: `Please wait ${retryAfterSeconds}s before requesting another link.`,
    });
  }
  resetCooldownByEmail.set(email, now);

  try {
    const user = await User.findOne({ email });
    // Verification is required for account recovery (Task 2.3).
    if (user && user.emailVerified) {
      const nowDate = new Date(now);
      // Only the newest reset link works (Task 2.6).
      await PasswordResetToken.updateMany(
        { userId: user._id, usedAt: null },
        { $set: { usedAt: nowDate } }
      );

      const rawToken = crypto.randomBytes(32).toString("hex");
      await PasswordResetToken.create({
        userId: user._id,
        email: user.email,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(now + RESET_TOKEN_TTL_MS),
      });

      try {
        await sendPasswordResetEmail({
          to: user.email,
          name: user.name,
          resetUrl: buildResetPasswordUrl(rawToken),
        });
      } catch (emailErr) {
        console.error("Password reset email failed:", emailErr);
      }
    }

    return res.status(httpStatus.OK).json({
      success: true,
      retryAfterSeconds: Math.ceil(RESET_RESEND_COOLDOWN_MS / 1000),
      message: FORGOT_PASSWORD_MESSAGE,
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

const LINK_EXPIRED_MESSAGE = "This link has expired or was already used";

const linkExpired = (res) =>
  res.status(httpStatus.BAD_REQUEST).json({
    success: false,
    code: "INVALID_TOKEN",
    message: LINK_EXPIRED_MESSAGE,
  });

const findUsableResetToken = (token) =>
  PasswordResetToken.findOne({
    tokenHash: hashToken(token),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });

// CHECK RESET LINK (Task 2.6: lets the page show the expired state on open)
const checkResetToken = async (req, res) => {
  const { token } = req.body || {};
  if (typeof token !== "string" || !token.trim()) return linkExpired(res);
  try {
    const record = await findUsableResetToken(token.trim());
    if (!record) return linkExpired(res);
    return res.status(httpStatus.OK).json({ success: true });
  } catch (error) {
    console.error("Check reset token error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// RESET PASSWORD (Task 2.6: valid 30 minutes, usable once, newest link only)
const resetPassword = async (req, res) => {
  const { token, password: rawPassword, confirmPassword: rawConfirm } = req.body || {};
  if (typeof token !== "string" || !token.trim()) return linkExpired(res);
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const confirmPassword = typeof rawConfirm === "string" ? rawConfirm : "";

  try {
    const record = await findUsableResetToken(token.trim());
    if (!record) return linkExpired(res);

    const user = await User.findById(record.userId);
    if (!user) return linkExpired(res);

    const errors = {};
    const passwordError = getPasswordError(password, user.username);
    if (passwordError) errors.password = passwordError;
    if (!confirmPassword) {
      errors.confirmPassword = "Please confirm your password";
    } else if (password && confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match";
    }
    if (Object.keys(errors).length > 0) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Please fix the errors below",
        errors,
      });
    }

    // Claim the token atomically so a double submit can't use it twice.
    const claimed = await PasswordResetToken.findOneAndUpdate(
      { _id: record._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );
    if (!claimed) return linkExpired(res);

    user.password = await bcrypt.hash(password, 10);
    await user.save();

    // Task 2.7: sign out everywhere, clear any lockout, and send security email.
    await revokeAllUserSessions(user._id, "password-reset");
    const lockoutKeys = [`uid:${user._id}`];
    if (user.email) lockoutKeys.push(`id:${user.email.toLowerCase()}`);
    if (user.username) lockoutKeys.push(`id:${user.username.toLowerCase()}`);
    await LoginAttempt.deleteMany({
      $or: [{ userId: user._id }, { key: { $in: lockoutKeys } }],
    });
    clearSessionCookie(res);

    if (user.email) {
      try {
        await sendPasswordChangedEmail({ to: user.email, name: user.name });
      } catch (emailErr) {
        console.error("Password changed security email failed:", emailErr);
      }
    }

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Your password has been reset and you've been signed out on all devices. Please sign in with your new password.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// CHANGE PASSWORD (Task 2.7: signed-in change; signs out all OTHER devices only)
const parseUserAgent = (ua = "") => {
  const s = String(ua);
  const deviceType = /ipad|tablet/i.test(s)
    ? "Tablet"
    : /mobi|android|iphone|ipod/i.test(s)
      ? "Mobile"
      : "Desktop";

  let browser = "Browser";
  if (/edg\//i.test(s)) browser = "Edge";
  else if (/opr\/|opera/i.test(s)) browser = "Opera";
  else if (/chrome|crios/i.test(s) && !/edg\//i.test(s)) browser = "Chrome";
  else if (/firefox|fxios/i.test(s)) browser = "Firefox";
  else if (/safari/i.test(s) && !/chrome|crios/i.test(s)) browser = "Safari";

  return { deviceType, browser };
};

const formatApproxLocation = (ip = "") => {
  const cleaned = String(ip || "").replace(/^::ffff:/, "").trim();
  if (
    !cleaned ||
    cleaned === "::1" ||
    cleaned === "127.0.0.1" ||
    cleaned.startsWith("192.168.") ||
    cleaned.startsWith("10.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(cleaned)
  ) {
    return "Local network";
  }
  return `IP ${cleaned}`;
};

// GET SESSIONS (Task 4.5: list all active sessions for the signed-in user)
const getSessions = async (req, res) => {
  try {
    const now = new Date();
    const currentId = String(req.authSession._id);
    const sessions = await Session.find({
      userId: req.user._id,
      revokedAt: null,
      expiresAt: { $gt: now },
    }).sort({ lastActiveAt: -1 });

    const list = sessions
      .map((s) => {
        const { deviceType, browser } = parseUserAgent(s.userAgent);
        return {
          id: String(s._id),
          deviceType,
          browser,
          location: formatApproxLocation(s.ip),
          createdAt: s.createdAt,
          lastActiveAt: s.lastActiveAt || s.createdAt,
          isCurrent: String(s._id) === currentId,
        };
      })
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));

    return res.status(httpStatus.OK).json({
      success: true,
      sessions: list,
    });
  } catch (error) {
    console.error("Get sessions error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not load sessions.",
    });
  }
};

// REVOKE SINGLE SESSION (Task 4.6: remotely end another session)
const revokeSession = async (req, res) => {
  const { sessionId } = req.params;
  if (!sessionId || !/^[a-fA-F0-9]{24}$/.test(sessionId)) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Invalid session ID.",
    });
  }
  if (String(sessionId) === String(req.authSession._id)) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Use Sign out in the header to end this device's session.",
    });
  }

  try {
    await Session.findOneAndUpdate(
      { _id: sessionId, userId: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "remote-logout" } }
    );
    return res.status(httpStatus.OK).json({
      success: true,
      message: "Session signed out.",
    });
  } catch (error) {
    console.error("Revoke session error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not sign out that session. Please try again.",
    });
  }
};

// REVOKE ALL OTHER SESSIONS (Task 4.6: keep current device signed in)
const revokeOtherSessions = async (req, res) => {
  try {
    const result = await Session.updateMany(
      { userId: req.user._id, _id: { $ne: req.authSession._id }, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "remote-logout-all" } }
    );
    return res.status(httpStatus.OK).json({
      success: true,
      revokedCount: result.modifiedCount || 0,
      message: "Signed out of all other devices.",
    });
  } catch (error) {
    console.error("Revoke other sessions error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not sign out of other devices. Please try again.",
    });
  }
};

// UPDATE PROFILE (Task 4.1: edit full name and username)
const updateProfile = async (req, res) => {
  const rawName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const rawUsername = typeof req.body?.username === "string" ? req.body.username.trim() : "";

  const errors = {};
  if (!rawName) {
    errors.name = "Full name is required";
  } else if (rawName.length < 2 || rawName.length > 50) {
    errors.name = "Full name must be 2 to 50 characters";
  }

  if (!rawUsername) {
    errors.username = "Username is required";
  } else if (!/^[A-Za-z0-9_]{3,30}$/.test(rawUsername)) {
    errors.username =
      "Username must be 3 to 30 characters (letters, numbers, and underscores only)";
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    const user = req.user;
    if (rawUsername.toLowerCase() !== user.username.toLowerCase()) {
      const taken = await User.exists({
        _id: { $ne: user._id },
        username: { $regex: new RegExp(`^${escapeRegExp(rawUsername)}$`, "i") },
      });
      if (taken) {
        return res.status(httpStatus.CONFLICT).json({
          success: false,
          message: "Username is already taken",
          errors: { username: "Username is already taken" },
        });
      }
    }

    user.name = rawName;
    user.username = rawUsername;
    await user.save();

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Profile updated.",
      user: publicUser(user),
    });
  } catch (error) {
    if (error?.code === 11000 && (error.keyPattern?.username || error.keyValue?.username)) {
      return res.status(httpStatus.CONFLICT).json({
        success: false,
        message: "Username is already taken",
        errors: { username: "Username is already taken" },
      });
    }
    console.error("Update profile error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// DELETE ACCOUNT (Task 4.8: permanently remove account after password/provider re-auth + DELETE)
const deleteAccount = async (req, res) => {
  const confirmation =
    typeof req.body?.confirmation === "string" ? req.body.confirmation.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  const errors = {};
  if (confirmation !== "DELETE") {
    errors.confirmation = "Type DELETE to confirm";
  }

  const user = req.user;
  if (user.password) {
    if (!password) {
      errors.password = "Password is required";
    }
  } else {
    // Provider-only account: require recent re-verification cookie (set by /auth/google/reauth-delete)
    // or a fresh session created within the last 5 minutes.
    const reauthCookie = req.cookies?.lt_delete_reauth;
    const isFreshSession =
      req.authSession?.createdAt &&
      Date.now() - req.authSession.createdAt.getTime() <= 5 * 60 * 1000;
    if (reauthCookie !== String(user._id) && !isFreshSession) {
      errors.reauth = "Please re-verify with Google before deleting your account.";
    }
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    if (user.password) {
      const matches = await bcrypt.compare(password, user.password);
      if (!matches) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: "Please fix the errors below",
          errors: { password: "Password is incorrect." },
        });
      }
    }

    // Replace username in meeting records with "Deleted user".
    await Meeting.updateMany(
      { user_id: user.username },
      { $set: { user_id: "Deleted user" } }
    );

    // Clean up all sessions, tokens, and lockout records.
    await Promise.all([
      Session.deleteMany({ userId: user._id }),
      RetiredSessionToken.deleteMany({ userId: user._id }),
      LoginAttempt.deleteMany({ userId: user._id }),
      VerificationToken.deleteMany({ userId: user._id }),
      PasswordResetToken.deleteMany({ userId: user._id }),
    ]);

    await User.deleteOne({ _id: user._id });

    clearSessionCookie(res);
    res.clearCookie("lt_delete_reauth", { path: "/api/user" });

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Your account was deleted.",
    });
  } catch (error) {
    console.error("Delete account error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not delete account. Please try again.",
    });
  }
};

// UPDATE MEETING PREFERENCES (Task 4.7: default display name, mic off, camera off)
const updateMeetingPreferences = async (req, res) => {
  const rawDisplayName =
    typeof req.body?.defaultDisplayName === "string"
      ? req.body.defaultDisplayName.trim()
      : "";
  const joinMuted = Boolean(req.body?.joinMuted);
  const joinCameraOff = Boolean(req.body?.joinCameraOff);

  if (rawDisplayName && (rawDisplayName.length < 2 || rawDisplayName.length > 50)) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors: {
        defaultDisplayName: "Display name must be 2 to 50 characters",
      },
    });
  }

  try {
    const user = req.user;
    user.meetingPreferences = {
      defaultDisplayName: rawDisplayName,
      joinMuted,
      joinCameraOff,
    };
    await user.save();

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Meeting preferences saved.",
      user: publicUser(user),
    });
  } catch (error) {
    console.error("Update meeting preferences error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not save meeting preferences. Please try again.",
    });
  }
};

// REQUEST EMAIL CHANGE (Task 4.3: verify new email before switching active email)
const requestEmailChange = async (req, res) => {
  const newEmail =
    typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";

  const errors = {};
  if (!newEmail) {
    errors.email = "Email is required";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    errors.email = "Enter a valid email address";
  } else if (req.user.email && newEmail === req.user.email.toLowerCase()) {
    errors.email = "New email must be different from your current email";
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    const user = req.user;
    const taken = await User.exists({
      _id: { $ne: user._id },
      email: newEmail,
    });
    if (taken) {
      return res.status(httpStatus.CONFLICT).json({
        success: false,
        message: "An account with this email already exists",
        errors: { email: "An account with this email already exists" },
      });
    }

    // Invalidate any previous unused email-change tokens for this user.
    const now = Date.now();
    await VerificationToken.updateMany(
      { userId: user._id, usedAt: null, email: { $ne: user.email } },
      { $set: { usedAt: new Date(now) } }
    );

    const rawToken = crypto.randomBytes(32).toString("hex");
    await VerificationToken.create({
      userId: user._id,
      email: newEmail,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(now + VERIFY_TOKEN_TTL_MS),
    });

    user.pendingEmail = newEmail;
    await user.save();

    await sendVerificationEmail({
      to: newEmail,
      name: user.name,
      verifyUrl: buildVerifyEmailUrl(rawToken),
    });

    return res.status(httpStatus.OK).json({
      success: true,
      message: `Verification link sent to ${newEmail}. Your current email stays active until verified.`,
      user: publicUser(user),
    });
  } catch (error) {
    console.error("Request email change error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not send verification email. Please try again.",
    });
  }
};

// UPDATE AVATAR (Task 4.2: upload cropped JPG/PNG/WebP up to 2 MB)
const AVATAR_DATA_URL_REGEX = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const updateAvatar = async (req, res) => {
  const avatar = typeof req.body?.avatar === "string" ? req.body.avatar.trim() : "";
  const match = AVATAR_DATA_URL_REGEX.exec(avatar);
  if (!match) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Unsupported file",
    });
  }

  const byteLength = Buffer.byteLength(match[2], "base64");
  if (byteLength > MAX_AVATAR_BYTES) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "File too large (max 2 MB).",
    });
  }

  try {
    const user = req.user;
    user.avatar = avatar;
    await user.save();
    return res.status(httpStatus.OK).json({
      success: true,
      message: "Profile picture updated.",
      user: publicUser(user),
    });
  } catch (error) {
    console.error("Update avatar error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not save profile picture. Please try again.",
    });
  }
};

// REMOVE AVATAR (Task 4.2: revert to initials avatar)
const removeAvatar = async (req, res) => {
  try {
    const user = req.user;
    user.avatar = null;
    await user.save();
    return res.status(httpStatus.OK).json({
      success: true,
      message: "Profile picture removed.",
      user: publicUser(user),
    });
  } catch (error) {
    console.error("Remove avatar error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Could not remove profile picture. Please try again.",
    });
  }
};

// SET PASSWORD (Task 3.5: provider-created accounts with no password yet)
const setPassword = async (req, res) => {
  const { password: rawPassword, confirmPassword: rawConfirm } = req.body || {};
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const confirmPassword = typeof rawConfirm === "string" ? rawConfirm : "";

  if (req.user.password) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "A password is already set on this account.",
    });
  }

  const errors = {};
  const passwordError = getPasswordError(password, req.user.username);
  if (passwordError) {
    errors.password = passwordError;
  }
  if (!confirmPassword) {
    errors.confirmPassword = "Please confirm your password";
  } else if (password && confirmPassword !== password) {
    errors.confirmPassword = "Passwords do not match";
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    const user = req.user;
    user.password = await bcrypt.hash(password, 10);
    await user.save();

    // Task 2.7 outcomes: keep this session, revoke other sessions, clear lockouts.
    await Session.updateMany(
      { userId: user._id, _id: { $ne: req.authSession._id }, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "password-change" } }
    );
    await LoginAttempt.deleteMany({ userId: user._id });

    if (user.email) {
      try {
        await sendPasswordChangedEmail({
          to: user.email,
          name: user.name,
        });
      } catch (emailError) {
        console.error("Failed to send password-changed email:", emailError);
      }
    }

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Password set. You can now sign in with your password or Google.",
      user: publicUser(user),
    });
  } catch (error) {
    console.error("Set password error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

const changePassword = async (req, res) => {
  const {
    currentPassword: rawCurrent,
    newPassword: rawNew,
    confirmPassword: rawConfirm,
  } = req.body || {};

  const currentPassword = typeof rawCurrent === "string" ? rawCurrent : "";
  const newPassword = typeof rawNew === "string" ? rawNew : "";
  const confirmPassword = typeof rawConfirm === "string" ? rawConfirm : "";

  const errors = {};
  if (!currentPassword) {
    errors.currentPassword = "Current password is required";
  }
  const newPasswordError = getPasswordError(newPassword, req.user.username);
  if (newPasswordError) {
    errors.newPassword = newPasswordError;
  }
  if (!confirmPassword) {
    errors.confirmPassword = "Please confirm your new password";
  } else if (newPassword && confirmPassword !== newPassword) {
    errors.confirmPassword = "Passwords do not match";
  }

  if (Object.keys(errors).length > 0) {
    return res.status(httpStatus.BAD_REQUEST).json({
      success: false,
      message: "Please fix the errors below",
      errors,
    });
  }

  try {
    const user = req.user;
    const currentMatches = user.password
      ? await bcrypt.compare(currentPassword, user.password)
      : false;
    if (!currentMatches) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Please fix the errors below",
        errors: { currentPassword: "Current password is incorrect." },
      });
    }

    const sameAsCurrent = await bcrypt.compare(newPassword, user.password);
    if (sameAsCurrent) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: "Please fix the errors below",
        errors: { newPassword: "New password must be different from your current password." },
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    // Sign out every OTHER device while keeping this device signed in.
    await Session.updateMany(
      { userId: user._id, _id: { $ne: req.authSession._id }, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "password-change" } }
    );

    if (user.email) {
      try {
        await sendPasswordChangedEmail({ to: user.email, name: user.name });
      } catch (emailErr) {
        console.error("Password changed security email failed:", emailErr);
      }
    }

    return res.status(httpStatus.OK).json({
      success: true,
      message: "Password updated. All other devices have been signed out.",
    });
  } catch (error) {
    console.error("Change password error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
};

// LOGOUT (ends only this device's session)
const logout = async (req, res) => {
  try {
    const session = await findActiveSessionByToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (session) {
      session.revokedAt = new Date();
      session.revokedReason = "sign-out";
      await session.save();
    }
  } catch (error) {
    console.error("Logout error:", error);
  }
  clearSessionCookie(res);
  return res.status(httpStatus.OK).json({ success: true, message: "Signed out" });
};

// LOGOUT ALL (Task 1.5: ends every session on every device for this user)
const logoutAll = async (req, res) => {
  try {
    await revokeAllUserSessions(req.user._id, "sign-out-all");
  } catch (error) {
    console.error("Logout all error:", error);
    return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Something went wrong. Please try again shortly.",
    });
  }
  clearSessionCookie(res);
  return res.status(httpStatus.OK).json({ success: true, message: "Signed out of all devices" });
};

const getUserHistory = async (req, res) => {
  try {
    const user = req.user;

    const meetings = await Meeting.find({ user_id: user.username })
      .sort({ date: -1 });

    return res.json(meetings);

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};


const addToHistory = async (req, res) => {
  const { meeting_code } = req.body || {};

  if (!meeting_code) {
    return res.status(400).json({
      success: false,
      message: "Meeting code missing"
    });
  }

  try {
    const user = req.user;

    const newMeeting = new Meeting({
      user_id: user.username,
      meetingCode: meeting_code
    });

    await newMeeting.save();

    console.log("Meeting saved:", newMeeting);

    return res.status(201).json({
      success: true,
      message: "Meeting added to history"
    });

  } catch (error) {
    console.error("Error saving meeting:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};



export { login, register, refreshSession, getMe, getSessions, revokeSession, revokeOtherSessions, updateProfile, updateMeetingPreferences, deleteAccount, requestEmailChange, updateAvatar, removeAvatar, resendVerification, verifyEmail, forgotPassword, checkResetToken, resetPassword, setPassword, changePassword, logout, logoutAll, getUserHistory, addToHistory }