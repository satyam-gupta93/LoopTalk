import crypto from "crypto";
import httpStatus from "http-status";
import { User } from "../models/userModel.js";
import { OAuthState } from "../models/oauthStateModel.js";
import { PendingOAuth } from "../models/pendingOAuthModel.js";
import { buildGoogleAuthUrl, exchangeGoogleCode, isGoogleConfigured } from "../utils/google.js";
import { sendVerificationEmail } from "../utils/email.js";
import {
    SESSION_COOKIE_NAME,
    createSession,
    findActiveSessionByToken,
    hashToken,
    publicUser,
    sessionResponse,
    setSessionCookie,
} from "../utils/session.js";

const STATE_TTL_MS = 10 * 60 * 1000;
const PENDING_OAUTH_TTL_MS = 30 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STATE_COOKIE_NAME = "lt_oauth_state";
const DEFAULT_NEXT = "/home";

const getAppOrigin = () => {
    const origins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);
    return origins[0] || "http://localhost:5173";
};

// Same rule as the frontend's getSafeRedirect: only same-app paths.
const getSafeNext = (target) => {
    if (
        typeof target === "string" &&
        target.length <= 2000 &&
        target.startsWith("/") &&
        !target.startsWith("//") &&
        !target.includes("\\") &&
        !target.startsWith("/auth")
    ) {
        return target;
    }
    return DEFAULT_NEXT;
};

// The state cookie ties the attempt to the browser that started it, so a
// sign-in started elsewhere can't be completed in this browser.
const stateCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/user/auth/google",
});

const redirectToSignIn = (res, reason, next = DEFAULT_NEXT) => {
    const params = new URLSearchParams({ oauth: reason });
    if (next !== DEFAULT_NEXT) params.set("next", next);
    return res.redirect(`${getAppOrigin()}/auth?${params.toString()}`);
};

const redirectToProfile = (res, reason) => {
    const params = new URLSearchParams({ oauth: reason });
    return res.redirect(`${getAppOrigin()}/profile?${params.toString()}`);
};

const sameValue = (a, b) => {
    const left = Buffer.from(String(a || ""));
    const right = Buffer.from(String(b || ""));
    return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Builds a unique username that satisfies Task 1.1 rules: 3–30 chars,
// letters, numbers, and underscores only.
const generateUniqueUsername = async (profile) => {
    const rawSource =
        (profile.email ? profile.email.split("@")[0] : "") ||
        profile.name ||
        "user";
    let base = rawSource
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 22);
    if (base.length < 3) {
        base = `user_${base}`.replace(/_+$/, "");
        if (base.length < 3) base = "user";
    }

    for (let attempt = 0; attempt < 10; attempt += 1) {
        const suffix = attempt === 0 ? "" : `_${crypto.randomInt(1000, 99999)}`;
        const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
        const exists = await User.exists({
            username: { $regex: new RegExp(`^${escapeRegExp(candidate)}$`, "i") },
        });
        if (!exists) return candidate;
    }

    return `user_${crypto.randomBytes(6).toString("hex")}`;
};

const buildDisplayName = (profile) => {
    const raw = (profile.name || (profile.email ? profile.email.split("@")[0] : "") || "")
        .trim()
        .slice(0, 50);
    return raw.length >= 2 ? raw : "LoopTalk User";
};

// GET /api/user/auth/google/start?next=/path
const startGoogleSignIn = async (req, res) => {
    const next = getSafeNext(req.query.next);
    try {
        if (!isGoogleConfigured()) {
            console.warn("Google sign-in is not configured (GOOGLE_CLIENT_ID / SECRET / REDIRECT_URI).");
            return redirectToSignIn(res, "failed", next);
        }

        const state = crypto.randomBytes(32).toString("hex");
        await OAuthState.create({
            stateHash: hashToken(state),
            provider: "google",
            next,
            expiresAt: new Date(Date.now() + STATE_TTL_MS),
        });

        res.cookie(STATE_COOKIE_NAME, state, { ...stateCookieOptions(), maxAge: STATE_TTL_MS });
        return res.redirect(buildGoogleAuthUrl(state));
    } catch (error) {
        console.error("Google sign-in start error:", error);
        return redirectToSignIn(res, "failed", next);
    }
};

// GET /api/user/auth/google/link (Task 3.4: link Google to the signed-in user)
const startGoogleLink = async (req, res) => {
    try {
        const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
        const session = await findActiveSessionByToken(sessionToken);
        if (!session) {
            return redirectToSignIn(res, "failed", "/profile");
        }
        if (!isGoogleConfigured()) {
            return redirectToProfile(res, "failed");
        }

        const state = crypto.randomBytes(32).toString("hex");
        await OAuthState.create({
            stateHash: hashToken(state),
            provider: "google",
            mode: "link",
            userId: session.userId,
            next: "/profile",
            expiresAt: new Date(Date.now() + STATE_TTL_MS),
        });

        res.cookie(STATE_COOKIE_NAME, state, { ...stateCookieOptions(), maxAge: STATE_TTL_MS });
        return res.redirect(buildGoogleAuthUrl(state));
    } catch (error) {
        console.error("Google link start error:", error);
        return redirectToProfile(res, "failed");
    }
};

// POST /api/user/auth/google/unlink (Task 3.4: unlink Google from signed-in user)
const unlinkGoogle = async (req, res) => {
    try {
        const user = await User.findById(req.userId);
        if (!user) {
            return res.status(httpStatus.NOT_FOUND).json({
                success: false,
                message: "Account not found.",
            });
        }
        if (!user.googleId) {
            return res.status(httpStatus.BAD_REQUEST).json({
                success: false,
                message: "Google is not connected to this account.",
            });
        }
        if (!user.password) {
            return res.status(httpStatus.BAD_REQUEST).json({
                success: false,
                code: "PASSWORD_REQUIRED",
                message: "Set a password before unlinking.",
            });
        }

        const updated = await User.findByIdAndUpdate(
            user._id,
            { $unset: { googleId: 1 } },
            { new: true }
        );
        return res.status(httpStatus.OK).json({
            success: true,
            message: "Google account disconnected.",
            user: publicUser(updated),
        });
    } catch (error) {
        console.error("Google unlink error:", error);
        return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
            success: false,
            message: "Something went wrong. Please try again shortly.",
        });
    }
};

// GET /api/user/auth/google/callback?code=...&state=...  (or ?error=access_denied)
const googleCallback = async (req, res) => {
    const { code, state, error } = req.query;
    const cookieState = req.cookies?.[STATE_COOKIE_NAME];
    res.clearCookie(STATE_COOKIE_NAME, stateCookieOptions());

    let attempt = null;
    try {
        if (typeof state === "string" && sameValue(state, cookieState)) {
            // Claimed atomically so a replayed callback can't use it again.
            attempt = await OAuthState.findOneAndUpdate(
                {
                    stateHash: hashToken(state),
                    provider: "google",
                    usedAt: null,
                    expiresAt: { $gt: new Date() },
                },
                { $set: { usedAt: new Date() } },
                { new: true }
            );
        }
        const isLinkMode = attempt?.mode === "link";
        const next = getSafeNext(attempt?.next);

        if (error === "access_denied") {
            return isLinkMode
                ? redirectToProfile(res, "cancelled")
                : redirectToSignIn(res, "cancelled", next);
        }
        if (!attempt || typeof code !== "string" || !code) {
            return isLinkMode
                ? redirectToProfile(res, "failed")
                : redirectToSignIn(res, "failed", next);
        }

        const profile = await exchangeGoogleCode(code);

        if (isLinkMode) {
            const target = await User.findById(attempt.userId);
            if (!target) return redirectToSignIn(res, "failed", "/profile");

            const alreadyLinked = await User.findOne({ googleId: profile.googleId });
            if (alreadyLinked && String(alreadyLinked._id) !== String(target._id)) {
                return redirectToProfile(res, "linked_elsewhere");
            }

            try {
                const update = { googleId: profile.googleId };
                if (!target.avatar && profile.picture) update.avatar = profile.picture;
                await User.findByIdAndUpdate(target._id, { $set: update });
                return redirectToProfile(res, "linked");
            } catch (err) {
                if (isDuplicateGoogleId(err)) {
                    return redirectToProfile(res, "linked_elsewhere");
                }
                throw err;
            }
        }

        const { user, reason } = await resolveGoogleUser(profile);
        if (!user) {
            if (reason === "needs_email") {
                const pendingToken = crypto.randomBytes(32).toString("hex");
                await PendingOAuth.create({
                    tokenHash: hashToken(pendingToken),
                    provider: "google",
                    googleId: profile.googleId,
                    name: profile.name || "",
                    picture: profile.picture || "",
                    suggestedEmail: profile.email || null,
                    next,
                    expiresAt: new Date(Date.now() + PENDING_OAUTH_TTL_MS),
                });
                const params = new URLSearchParams({ token: pendingToken });
                if (profile.email) params.set("email", profile.email);
                return res.redirect(`${getAppOrigin()}/auth/complete-email?${params.toString()}`);
            }
            return redirectToSignIn(res, reason, next);
        }

        const { sessionToken } = await createSession(user, { rememberMe: true, req });
        setSessionCookie(res, sessionToken, true);
        return res.redirect(`${getAppOrigin()}${next}`);
    } catch (err) {
        console.error("Google sign-in callback error:", err);
        return attempt?.mode === "link"
            ? redirectToProfile(res, "failed")
            : redirectToSignIn(res, "failed", getSafeNext(attempt?.next));
    }
};

const isDuplicateGoogleId = (err) =>
    err?.code === 11000 && Boolean(err.keyPattern?.googleId || err.keyValue?.googleId);

// Returns { user } to sign in, or { reason } for the Sign In page message.
const resolveGoogleUser = async (profile) => {
    // Already linked: sign in to that account.
    const linked = await User.findOne({ googleId: profile.googleId });
    if (linked) return { user: linked };

    if (!profile.email || !profile.emailVerified) {
        return { reason: "needs_email" };
    }

    // Task 3.3: an account with the same email gets Google linked to it.
    const existing = await User.findOne({ email: profile.email });
    if (existing) {
        if (existing.googleId) {
            return { reason: "other_google" };
        }
        // An unverified email may have been registered by someone else, and
        // linking would hand them a way into the real owner's Google sign-in.
        if (!existing.emailVerified) {
            return { reason: "email_unverified" };
        }

        try {
            const update = { googleId: profile.googleId };
            if (!existing.avatar && profile.picture) update.avatar = profile.picture;
            // Only links if no other request linked a Google account first.
            const user = await User.findOneAndUpdate(
                { _id: existing._id, googleId: null },
                { $set: update },
                { new: true }
            );
            if (user) return { user };

            const current = await User.findById(existing._id);
            return current?.googleId === profile.googleId
                ? { user: current }
                : { reason: "other_google" };
        } catch (err) {
            if (isDuplicateGoogleId(err)) return { reason: "linked_elsewhere" };
            throw err;
        }
    }

    // Task 3.2: first-time Google user gets an account automatically.
    try {
        const user = await User.create({
            name: buildDisplayName(profile),
            username: await generateUniqueUsername(profile),
            email: profile.email,
            emailVerified: true,
            avatar: profile.picture || null,
            googleId: profile.googleId,
            password: null,
        });
        return { user };
    } catch (err) {
        if (isDuplicateGoogleId(err)) {
            // A parallel callback for the same Google account created it first.
            const user = await User.findOne({ googleId: profile.googleId });
            if (user) return { user };
            return { reason: "linked_elsewhere" };
        }
        throw err;
    }
};

// POST /api/user/auth/google/complete-email/send (Task 3.6)
const sendPendingOAuthEmail = async (req, res) => {
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";

    if (!token) {
        return res.status(httpStatus.BAD_REQUEST).json({
            success: false,
            code: "INVALID_TOKEN",
            message: "Sign-in session expired. Please sign in with Google again.",
        });
    }
    if (!email || !EMAIL_REGEX.test(email)) {
        return res.status(httpStatus.BAD_REQUEST).json({
            success: false,
            errors: { email: "Enter a valid email address" },
            message: "Please enter a valid email address.",
        });
    }

    try {
        const pending = await PendingOAuth.findOne({
            tokenHash: hashToken(token),
            usedAt: null,
            expiresAt: { $gt: new Date() },
        });
        if (!pending) {
            return res.status(httpStatus.BAD_REQUEST).json({
                success: false,
                code: "INVALID_TOKEN",
                message: "Sign-in session expired. Please sign in with Google again.",
            });
        }

        const verifyToken = crypto.randomBytes(32).toString("hex");
        pending.email = email;
        pending.verifyTokenHash = hashToken(verifyToken);
        await pending.save();

        const verifyUrl = `${getAppOrigin()}/auth/complete-email?verify=${encodeURIComponent(verifyToken)}`;
        await sendVerificationEmail({
            to: email,
            name: pending.name || "there",
            verifyUrl,
        });

        return res.status(httpStatus.OK).json({
            success: true,
            message: `We sent a verification link to ${email}. Click it to finish signing in.`,
        });
    } catch (error) {
        console.error("Send pending OAuth email error:", error);
        return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
            success: false,
            message: "Could not send verification email. Please try again.",
        });
    }
};

// POST /api/user/auth/google/complete-email/verify (Task 3.6)
const verifyPendingOAuthEmail = async (req, res) => {
    const verifyToken = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    if (!verifyToken) {
        return res.status(httpStatus.BAD_REQUEST).json({
            success: false,
            code: "INVALID_TOKEN",
            message: "This verification link has expired or was already used.",
        });
    }

    try {
        const pending = await PendingOAuth.findOneAndUpdate(
            {
                verifyTokenHash: hashToken(verifyToken),
                usedAt: null,
                expiresAt: { $gt: new Date() },
            },
            { $set: { usedAt: new Date() } },
            { new: true }
        );
        if (!pending || !pending.email) {
            return res.status(httpStatus.BAD_REQUEST).json({
                success: false,
                code: "INVALID_TOKEN",
                message: "This verification link has expired or was already used.",
            });
        }

        const { user, reason } = await resolveGoogleUser({
            googleId: pending.googleId,
            email: pending.email,
            emailVerified: true,
            name: pending.name,
            picture: pending.picture,
        });

        if (!user) {
            const messages = {
                linked_elsewhere: "This Google account is linked to another LoopTalk account.",
                other_google: "This LoopTalk account is already linked to a different Google account.",
                email_unverified:
                    "An account with this email exists but isn't verified yet. Sign in with your password and verify your email first.",
            };
            return res.status(httpStatus.BAD_REQUEST).json({
                success: false,
                code: reason,
                message: messages[reason] || "Sign-in failed, please try again.",
            });
        }

        const { session, sessionToken } = await createSession(user, { rememberMe: true, req });
        setSessionCookie(res, sessionToken, true);

        return res.status(httpStatus.OK).json({
            success: true,
            next: getSafeNext(pending.next),
            ...sessionResponse(user, session),
        });
    } catch (error) {
        console.error("Verify pending OAuth email error:", error);
        return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
            success: false,
            message: "Something went wrong. Please try again shortly.",
        });
    }
};

export {
    startGoogleSignIn,
    startGoogleLink,
    unlinkGoogle,
    googleCallback,
    sendPendingOAuthEmail,
    verifyPendingOAuthEmail,
};
