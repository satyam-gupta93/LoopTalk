import { createContext, useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import httpStatus from "http-status";
import server from "../../environment";
import { getSafeRedirect } from "../utils/redirect";

export const AuthContext = createContext({});

// withCredentials sends the httpOnly session cookie that keeps users
// signed in; the short-lived access token itself only lives in memory.
const client = axios.create({
    baseURL: `${server}/api/user`,
    withCredentials: true,
});

// Renew this many seconds before the access token expires.
const RENEW_BEFORE_EXPIRY_SECONDS = 60;
// Requests made this close to expiry renew first instead of risking a 401.
const REQUEST_EXPIRY_MARGIN_SECONDS = 5;
// After a network or server error, try renewing again after this delay.
const RENEW_RETRY_DELAY_MS = 30 * 1000;
const INITIAL_RESTORE_ATTEMPTS = 3;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Shared across StrictMode double-mounts so only one renewal runs at a time.
let renewalInFlight = null;

// Tells other tabs of this browser that the shared session cookie is gone.
const authChannel = typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("looptalk-auth")
    : null;
const SIGNED_OUT_MESSAGE = "signed-out";

const SESSION_REUSED_NOTICE =
    "For your security, you've been signed out on all devices. Please sign in again.";

const sessionEndedError = () => {
    const error = new Error("Session ended");
    error.sessionEnded = true;
    return error;
};

export const AuthProvider = ({ children }) => {

    const [userData, setUserData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    // Shown on the Sign In page to explain why the user was signed out.
    const [authNotice, setAuthNotice] = useState("");

    const accessTokenRef = useRef(null);
    const accessExpiresAtRef = useRef(0);
    const renewTimerRef = useRef(null);
    // Set when the session may have ended elsewhere (another tab signed out,
    // or background renewal was refused). The next user action confirms it.
    const sessionStaleRef = useRef(false);

    const navigate = useNavigate();

    const clearRenewTimer = () => {
        if (renewTimerRef.current) {
            clearTimeout(renewTimerRef.current);
            renewTimerRef.current = null;
        }
    };

    const dropAccessToken = useCallback(() => {
        clearRenewTimer();
        accessTokenRef.current = null;
        accessExpiresAtRef.current = 0;
    }, []);

    const clearSession = useCallback(() => {
        dropAccessToken();
        sessionStaleRef.current = false;
        setUserData(null);
    }, [dropAccessToken]);

    // `backgroundRenew` is assigned below; scheduling goes through a ref so
    // the timer always calls the latest version.
    const backgroundRenewRef = useRef(null);

    const scheduleRenewal = useCallback((delayMs) => {
        clearRenewTimer();
        renewTimerRef.current = setTimeout(() => {
            backgroundRenewRef.current?.();
        }, Math.max(delayMs, 0));
    }, []);

    const applySession = useCallback((data) => {
        accessTokenRef.current = data.accessToken;
        accessExpiresAtRef.current = Date.now() + data.expiresIn * 1000;
        sessionStaleRef.current = false;
        setUserData(data.user);
        scheduleRenewal((data.expiresIn - RENEW_BEFORE_EXPIRY_SECONDS) * 1000);
    }, [scheduleRenewal]);

    // Returns "ok", "signed-out" (no valid session), or "error" (network or
    // server problem, where the session may still be valid). Callers decide
    // what a refused renewal means for them.
    const renew = useCallback(async () => {
        if (!renewalInFlight) {
            renewalInFlight = client
                .post("/refresh")
                .then((response) => ({ status: "ok", data: response.data }))
                .catch((err) => {
                    if (err?.response?.status === httpStatus.UNAUTHORIZED) {
                        return { status: "signed-out", code: err.response.data?.code };
                    }
                    return { status: "error" };
                })
                .finally(() => {
                    renewalInFlight = null;
                });
        }

        const result = await renewalInFlight;
        if (result.status === "ok") {
            applySession(result.data);
        } else if (result.code === "SESSION_REUSED") {
            setAuthNotice(SESSION_REUSED_NOTICE);
        } else if (result.status === "error" && accessTokenRef.current) {
            // Never sign out an active user over a temporary failure.
            scheduleRenewal(RENEW_RETRY_DELAY_MS);
        }
        return result.status;
    }, [applySession, scheduleRenewal]);

    // Signs this tab out and sends the user to Sign In, keeping the current
    // page so they return to it afterwards.
    const endExpiredSession = useCallback(() => {
        clearSession();
        authChannel?.postMessage(SIGNED_OUT_MESSAGE);
        const { pathname, search } = window.location;
        if (!pathname.startsWith("/auth")) {
            navigate(`/auth?next=${encodeURIComponent(`${pathname}${search}`)}`, { replace: true });
        }
    }, [clearSession, navigate]);

    // Timer/visibility renewals never sign out on their own: a refused
    // renewal only marks the session stale, and the user's next action
    // ends it (Task 1.4).
    const backgroundRenew = useCallback(async () => {
        const status = await renew();
        if (status === "signed-out") {
            dropAccessToken();
            sessionStaleRef.current = true;
        }
        return status;
    }, [renew, dropAccessToken]);

    backgroundRenewRef.current = backgroundRenew;

    // Restore the session on load (page reload, new tab, browser restart).
    useEffect(() => {
        // Tokens from the old storage-based sign-in are no longer used.
        localStorage.removeItem("token");
        sessionStorage.removeItem("token");

        let cancelled = false;
        const restore = async () => {
            for (let attempt = 1; attempt <= INITIAL_RESTORE_ATTEMPTS; attempt += 1) {
                const status = await renew();
                if (status === "signed-out") clearSession();
                if (status !== "error" || attempt === INITIAL_RESTORE_ATTEMPTS) break;
                await wait(1000 * attempt);
            }
            if (!cancelled) setIsLoading(false);
        };
        restore();

        return () => {
            cancelled = true;
            clearRenewTimer();
        };
        // Runs once on mount; renew/clearSession are stable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Timers pause while a laptop sleeps, so renew as soon as the tab is
    // visible again if the token is close to expiring.
    useEffect(() => {
        const handleVisibility = () => {
            if (document.visibilityState !== "visible" || !accessTokenRef.current) return;
            const secondsLeft = (accessExpiresAtRef.current - Date.now()) / 1000;
            if (secondsLeft <= RENEW_BEFORE_EXPIRY_SECONDS) {
                backgroundRenewRef.current();
            }
        };
        document.addEventListener("visibilitychange", handleVisibility);
        return () => document.removeEventListener("visibilitychange", handleVisibility);
    }, []);

    // Signing out in another tab removes the shared session cookie. This tab
    // forgets its access token now and is signed out on its next action.
    // Also syncs email verification across tabs for the same account.
    useEffect(() => {
        if (!authChannel) return undefined;
        const handleMessage = (event) => {
            if (event.data === SIGNED_OUT_MESSAGE) {
                if (!accessTokenRef.current) return;
                dropAccessToken();
                sessionStaleRef.current = true;
                return;
            }
            if (event.data?.type === "email-verified") {
                setUserData((prev) =>
                    prev && String(prev.id) === String(event.data.userId)
                        ? {
                            ...prev,
                            emailVerified: true,
                            ...(event.data.email ? { email: event.data.email, pendingEmail: null } : {}),
                        }
                        : prev
                );
            }
        };
        authChannel.addEventListener("message", handleMessage);
        return () => authChannel.removeEventListener("message", handleMessage);
    }, [dropAccessToken]);

    // "Next action" for a stale session: any click or Enter re-checks the
    // session, then either carries on silently or sends the user to Sign In.
    useEffect(() => {
        const handleAction = async (event) => {
            if (!sessionStaleRef.current) return;
            if (event.type === "keydown" && event.key !== "Enter") return;
            sessionStaleRef.current = false;
            const status = await renew();
            if (status === "signed-out") {
                endExpiredSession();
            } else if (status === "error") {
                sessionStaleRef.current = true;
            }
        };
        document.addEventListener("click", handleAction, true);
        document.addEventListener("keydown", handleAction, true);
        return () => {
            document.removeEventListener("click", handleAction, true);
            document.removeEventListener("keydown", handleAction, true);
        };
    }, [renew, endExpiredSession]);

    // Sends an authenticated request. An expired or rejected access token is
    // renewed behind the scenes and the request retried once, so expiry never
    // loses the user's work. Requests failing together share one renewal.
    const authRequest = async (config) => {
        const secondsLeft = (accessExpiresAtRef.current - Date.now()) / 1000;
        if (!accessTokenRef.current || secondsLeft <= REQUEST_EXPIRY_MARGIN_SECONDS) {
            const status = await renew();
            if (status === "signed-out") {
                endExpiredSession();
                throw sessionEndedError();
            }
        }

        const send = (token) => client.request({
            ...config,
            headers: { ...config.headers, Authorization: `Bearer ${token}` },
        });

        const tokenUsed = accessTokenRef.current;
        try {
            return await send(tokenUsed);
        } catch (err) {
            if (err?.response?.status !== httpStatus.UNAUTHORIZED) throw err;

            // Only renew if nobody else already did since this request left.
            if (accessTokenRef.current === tokenUsed) {
                const status = await renew();
                if (status === "signed-out") {
                    endExpiredSession();
                    throw sessionEndedError();
                }
                if (status !== "ok") throw err;
            }

            try {
                return await send(accessTokenRef.current);
            } catch (retryErr) {
                if (retryErr?.response?.status === httpStatus.UNAUTHORIZED) {
                    endExpiredSession();
                    throw sessionEndedError();
                }
                throw retryErr;
            }
        }
    };

    const handleRegister = async (name, username, email, password) => {
        const request = await client.post("/register", {
            name,
            username,
            email,
            password,
        });

        if (request.status === httpStatus.CREATED) {
            // Task 1.1: sign-up signs the user in immediately and
            // takes them to Home with the verify-email notice.
            setAuthNotice("");
            applySession(request.data);
            navigate("/home", {
                state: { message: "Account created successfully. Please verify your email." },
            });
            return request.data.message;
        }
    };

    const handleLogin = async (identifier, password, rememberMe = true, redirectTo = "/home") => {
        const request = await client.post("/login", {
            identifier,
            password,
            rememberMe,
        });

        if (request.status === httpStatus.OK) {
            setAuthNotice("");
            applySession(request.data);
            navigate(getSafeRedirect(redirectTo), { replace: true });
        }
    };

    const handleLogout = async (redirectTo = "/") => {
        try {
            await client.post("/logout");
        } catch (err) {
            console.error("Logout request failed:", err);
        }
        clearSession();
        authChannel?.postMessage(SIGNED_OUT_MESSAGE);
        navigate(redirectTo, { replace: true });
    };

    const handleLogoutAll = async (redirectTo = "/") => {
        try {
            await authRequest({ method: "post", url: "/logout-all" });
        } catch (err) {
            if (!err?.sessionEnded) {
                console.error("Logout all request failed:", err);
            }
        }
        clearSession();
        authChannel?.postMessage(SIGNED_OUT_MESSAGE);
        navigate(redirectTo, { replace: true });
    };

    const resendVerificationEmail = async () => {
        const request = await authRequest({
            method: "post",
            url: "/resend-verification",
        });
        return request.data;
    };

    const verifyEmailToken = useCallback(async (token) => {
        const request = await client.post("/verify-email", { token });
        const { verifiedUserId, email } = request.data || {};
        if (verifiedUserId) {
            // Only update local user state if the verified email belongs to
            // the currently signed-in account (never switch accounts).
            setUserData((prev) =>
                prev && String(prev.id) === String(verifiedUserId)
                    ? {
                        ...prev,
                        emailVerified: true,
                        ...(email ? { email, pendingEmail: null } : {}),
                    }
                    : prev
            );
            authChannel?.postMessage({ type: "email-verified", userId: verifiedUserId, email });
        }
        return request.data;
    }, []);

    const requestPasswordReset = useCallback(async (email) => {
        const request = await client.post("/forgot-password", { email });
        return request.data;
    }, []);

    const checkResetToken = useCallback(async (token) => {
        const request = await client.post("/reset-password/check", { token });
        return request.data;
    }, []);

    const resetPassword = useCallback(async (token, password, confirmPassword) => {
        const request = await client.post("/reset-password", { token, password, confirmPassword });
        clearSession();
        authChannel?.postMessage(SIGNED_OUT_MESSAGE);
        return request.data;
    }, [clearSession]);

    const getSessions = useCallback(async () => {
        const request = await authRequest({ method: "get", url: "/sessions" });
        return request.data?.sessions || [];
    }, [authRequest]);

    const revokeSession = useCallback(async (sessionId) => {
        const request = await authRequest({
            method: "delete",
            url: `/sessions/${encodeURIComponent(sessionId)}`,
        });
        return request.data;
    }, [authRequest]);

    const revokeOtherSessions = useCallback(async () => {
        const request = await authRequest({
            method: "post",
            url: "/sessions/revoke-others",
        });
        return request.data;
    }, [authRequest]);

    const updateProfile = async ({ name, username }) => {
        const request = await authRequest({
            method: "patch",
            url: "/profile",
            data: { name, username },
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const deleteAccount = async ({ password, confirmation }) => {
        const request = await authRequest({
            method: "delete",
            url: "/account",
            data: { password, confirmation },
        });
        clearSession();
        authChannel?.postMessage(SIGNED_OUT_MESSAGE);
        navigate("/", {
            replace: true,
            state: { notice: request.data?.message || "Your account was deleted." },
        });
        return request.data;
    };

    const updateMeetingPreferences = async (preferences) => {
        const request = await authRequest({
            method: "patch",
            url: "/profile/preferences",
            data: preferences,
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const requestEmailChange = async (email) => {
        const request = await authRequest({
            method: "post",
            url: "/profile/email",
            data: { email },
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const updateAvatar = async (avatarDataUrl) => {
        const request = await authRequest({
            method: "put",
            url: "/profile/avatar",
            data: { avatar: avatarDataUrl },
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const removeAvatar = async () => {
        const request = await authRequest({
            method: "delete",
            url: "/profile/avatar",
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const setAccountPassword = async (password, confirmPassword) => {
        const request = await authRequest({
            method: "post",
            url: "/set-password",
            data: { password, confirmPassword },
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const changePassword = async (currentPassword, newPassword, confirmPassword) => {
        const request = await authRequest({
            method: "post",
            url: "/change-password",
            data: { currentPassword, newPassword, confirmPassword },
        });
        return request.data;
    };

    const sendOAuthCompletionEmail = async (token, email) => {
        const request = await client.post("/auth/google/complete-email/send", { token, email });
        return request.data;
    };

    const verifyOAuthCompletionEmail = async (token) => {
        const request = await client.post("/auth/google/complete-email/verify", { token });
        if (request.data?.accessToken && request.data?.user) {
            applySession(request.data);
        }
        return request.data;
    };

    const unlinkGoogle = async () => {
        const request = await authRequest({
            method: "post",
            url: "/auth/google/unlink",
        });
        if (request.data?.user) {
            setUserData(request.data.user);
        }
        return request.data;
    };

    const getHistoryOfUser = async () => {
        const request = await authRequest({ method: "get", url: "/get-all-activity" });
        return request.data;
    };

    const addToUserHistory = async (meetingCode) => {
        return authRequest({
            method: "post",
            url: "/add-to-activity",
            data: { meeting_code: meetingCode },
        });
    };

    const createMeeting = async (payload = {}) => {
        const request = await authRequest({
            method: "post",
            url: `${server}/api/meetings`,
            data: payload,
        });
        return request.data;
    };

    const createInstantMeeting = async () => createMeeting();

    const endMeeting = async (code) => {
        const request = await authRequest({
            method: "post",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/end`,
        });
        return request.data;
    };

    const restartMeeting = async (code) => {
        const request = await authRequest({
            method: "post",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/restart`,
        });
        return request.data;
    };

    const updateMeetingSettings = async (code, payload) => {
        const request = await authRequest({
            method: "patch",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/settings`,
            data: payload,
        });
        return request.data;
    };

    const getMeetingPassword = async (code) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/password`,
        });
        return request.data;
    };

    const getMeetingHistory = async (params = {}) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/history`,
            params,
        });
        return request.data;
    };

    const hideMeetingFromHistory = async (code) => {
        const request = await authRequest({
            method: "delete",
            url: `${server}/api/meetings/history/${encodeURIComponent(code)}`,
        });
        return request.data;
    };

    const getMeetingAttendance = async (code) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/attendance`,
        });
        return request.data;
    };

    const getMeetingPolls = async (code) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/polls`,
        });
        return request.data;
    };

    const getMeetingQuestions = async (code) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/questions`,
        });
        return request.data;
    };

    const getMeetingNotes = async (code) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/notes`,
        });
        return request.data;
    };

    // Without a session id, the newest one.
    const getMeetingWhiteboard = async (code, sessionId = null) => {
        const request = await authRequest({
            method: "get",
            url: `${server}/api/meetings/${encodeURIComponent(code)}/whiteboard`,
            params: sessionId ? { session: sessionId } : {},
        });
        return request.data;
    };

    // Fresh access token for identifying this user to the meeting socket, or null when signed out.
    const getAccessToken = async () => {
        const secondsLeft = (accessExpiresAtRef.current - Date.now()) / 1000;
        if (!accessTokenRef.current || secondsLeft <= REQUEST_EXPIRY_MARGIN_SECONDS) {
            const status = await renew();
            if (status !== "ok") return null;
        }
        return accessTokenRef.current;
    };

    return (
        <AuthContext.Provider
            value={{
                userData,
                setUserData,
                isLoading,
                isAuthenticated: Boolean(userData),
                authNotice,
                handleRegister,
                handleLogin,
                handleLogout,
                handleLogoutAll,
                resendVerificationEmail,
                verifyEmailToken,
                requestPasswordReset,
                checkResetToken,
                resetPassword,
                getSessions,
                revokeSession,
                revokeOtherSessions,
                updateProfile,
                updateMeetingPreferences,
                deleteAccount,
                requestEmailChange,
                updateAvatar,
                removeAvatar,
                setAccountPassword,
                changePassword,
                unlinkGoogle,
                sendOAuthCompletionEmail,
                verifyOAuthCompletionEmail,
                getHistoryOfUser,
                addToUserHistory,
                createMeeting,
                createInstantMeeting,
                endMeeting,
                restartMeeting,
                updateMeetingSettings,
                getMeetingPassword,
                getMeetingHistory,
                hideMeetingFromHistory,
                getMeetingAttendance,
                getMeetingPolls,
                getMeetingQuestions,
                getMeetingNotes,
                getMeetingWhiteboard,
                getAccessToken,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};
