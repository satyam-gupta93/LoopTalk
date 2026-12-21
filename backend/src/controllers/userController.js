import { User } from "../models/userModel.js";
import { Meeting } from "../models/meetingModel.js";
import { Session } from "../models/sessionModel.js";
import httpStatus from "http-status";
import bcrypt from "bcrypt";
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

  if (!password) {
    errors.password = "Password is required";
  } else if (password.length < 8 || password.length > 128) {
    errors.password = "Password must be 8 to 128 characters";
  } else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    errors.password = "Password must include at least one letter and one number";
  } else if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    errors.password = "Password is too common. Choose a less common password.";
  } else if (username && password.toLowerCase() === username.toLowerCase()) {
    errors.password = "Password must not be the same as your username";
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
    if (!user) {
      return res.status(httpStatus.UNAUTHORIZED).json({
        success: false,
        message: "Invalid username or password",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(httpStatus.UNAUTHORIZED).json({
        success: false,
        message: "Invalid username or password",
      });
    }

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



export { login, register, refreshSession, getMe, logout, logoutAll, getUserHistory, addToHistory }