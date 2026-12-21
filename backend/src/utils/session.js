import crypto from "crypto";
import jwt from "jsonwebtoken";
import { Session } from "../models/sessionModel.js";

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const SESSION_COOKIE_NAME = "lt_session";

const DAY_MS = 24 * 60 * 60 * 1000;
// "Remember me": signed out after 7 days without any activity.
const REMEMBERED_TTL_MS = 7 * DAY_MS;
// Without "Remember me" the browser drops the cookie on close; this is
// only a server-side backstop for browsers that restore session cookies.
const SESSION_ONLY_TTL_MS = 1 * DAY_MS;

let generatedSecret = null;
const getAccessSecret = () => {
    if (process.env.JWT_ACCESS_SECRET) return process.env.JWT_ACCESS_SECRET;
    if (!generatedSecret) {
        // Access tokens are short-lived and silently renewed, so a per-process
        // secret only costs one renewal after a restart. Set the env var in
        // production so tokens survive restarts and multiple instances.
        console.warn("JWT_ACCESS_SECRET is not set; using a temporary secret for this process.");
        generatedSecret = crypto.randomBytes(48).toString("hex");
    }
    return generatedSecret;
};

const isCrossSiteCookie = () =>
    process.env.NODE_ENV === "production" || process.env.COOKIE_CROSS_SITE === "true";

const cookieOptions = () => ({
    httpOnly: true,
    secure: isCrossSiteCookie(),
    sameSite: isCrossSiteCookie() ? "none" : "lax",
    path: "/api/user",
});

export const hashToken = (token) =>
    crypto.createHash("sha256").update(token).digest("hex");

const sessionTtlMs = (rememberMe) => (rememberMe ? REMEMBERED_TTL_MS : SESSION_ONLY_TTL_MS);

export const publicUser = (user) => ({
    id: user._id,
    name: user.name,
    username: user.username,
    email: user.email || null,
    emailVerified: Boolean(user.emailVerified),
});

export const signAccessToken = (user, session) =>
    jwt.sign(
        { sub: String(user._id), sid: String(session._id) },
        getAccessSecret(),
        { expiresIn: ACCESS_TOKEN_TTL_SECONDS }
    );

export const verifyAccessToken = (token) => jwt.verify(token, getAccessSecret());

export const createSession = async (user, { rememberMe, req }) => {
    const sessionToken = crypto.randomBytes(48).toString("hex");
    const session = await Session.create({
        userId: user._id,
        tokenHash: hashToken(sessionToken),
        rememberMe: Boolean(rememberMe),
        expiresAt: new Date(Date.now() + sessionTtlMs(rememberMe)),
        lastActiveAt: new Date(),
        userAgent: String(req.get("user-agent") || "").slice(0, 300),
        ip: req.ip || "",
    });
    return { session, sessionToken };
};

// Pushes the inactivity deadline forward; called on every renewal.
export const extendSession = async (session) => {
    session.lastActiveAt = new Date();
    session.expiresAt = new Date(Date.now() + sessionTtlMs(session.rememberMe));
    await session.save();
    return session;
};

export const findActiveSessionByToken = async (sessionToken) => {
    if (!sessionToken) return null;
    return Session.findOne({
        tokenHash: hashToken(sessionToken),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
    });
};

export const setSessionCookie = (res, sessionToken, rememberMe) => {
    const options = cookieOptions();
    if (rememberMe) {
        options.maxAge = REMEMBERED_TTL_MS;
    }
    res.cookie(SESSION_COOKIE_NAME, sessionToken, options);
};

export const clearSessionCookie = (res) => {
    res.clearCookie(SESSION_COOKIE_NAME, cookieOptions());
};

export const sessionResponse = (user, session) => ({
    accessToken: signAccessToken(user, session),
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: publicUser(user),
});
