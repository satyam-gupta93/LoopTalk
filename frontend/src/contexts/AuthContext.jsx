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
// After a network or server error, try renewing again after this delay.
const RENEW_RETRY_DELAY_MS = 30 * 1000;
const INITIAL_RESTORE_ATTEMPTS = 3;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Shared across StrictMode double-mounts so only one renewal runs at a time.
let renewalInFlight = null;

export const AuthProvider = ({ children }) => {

    const [userData, setUserData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);

    const accessTokenRef = useRef(null);
    const accessExpiresAtRef = useRef(0);
    const renewTimerRef = useRef(null);

    const navigate = useNavigate();

    const clearRenewTimer = () => {
        if (renewTimerRef.current) {
            clearTimeout(renewTimerRef.current);
            renewTimerRef.current = null;
        }
    };

    const clearSession = useCallback(() => {
        clearRenewTimer();
        accessTokenRef.current = null;
        accessExpiresAtRef.current = 0;
        setUserData(null);
    }, []);

    // `renew` is assigned below; scheduling goes through a ref so the timer
    // always calls the latest version.
    const renewRef = useRef(null);

    const scheduleRenewal = useCallback((delayMs) => {
        clearRenewTimer();
        renewTimerRef.current = setTimeout(() => {
            renewRef.current?.();
        }, Math.max(delayMs, 0));
    }, []);

    const applySession = useCallback((data) => {
        accessTokenRef.current = data.accessToken;
        accessExpiresAtRef.current = Date.now() + data.expiresIn * 1000;
        setUserData(data.user);
        scheduleRenewal((data.expiresIn - RENEW_BEFORE_EXPIRY_SECONDS) * 1000);
    }, [scheduleRenewal]);

    // Returns "ok", "signed-out" (no valid session), or "error" (network or
    // server problem, where the session may still be valid).
    const renew = useCallback(async () => {
        if (!renewalInFlight) {
            renewalInFlight = client
                .post("/refresh")
                .then((response) => ({ status: "ok", data: response.data }))
                .catch((err) => {
                    if (err?.response?.status === httpStatus.UNAUTHORIZED) {
                        return { status: "signed-out" };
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
        } else if (result.status === "signed-out") {
            clearSession();
        } else if (accessTokenRef.current) {
            // Never sign out an active user over a temporary failure.
            scheduleRenewal(RENEW_RETRY_DELAY_MS);
        }
        return result.status;
    }, [applySession, clearSession, scheduleRenewal]);

    renewRef.current = renew;

    // Restore the session on load (page reload, new tab, browser restart).
    useEffect(() => {
        // Tokens from the old storage-based sign-in are no longer used.
        localStorage.removeItem("token");
        sessionStorage.removeItem("token");

        let cancelled = false;
        const restore = async () => {
            for (let attempt = 1; attempt <= INITIAL_RESTORE_ATTEMPTS; attempt += 1) {
                const status = await renewRef.current();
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
    }, []);

    // Timers pause while a laptop sleeps, so renew as soon as the tab is
    // visible again if the token is close to expiring.
    useEffect(() => {
        const handleVisibility = () => {
            if (document.visibilityState !== "visible" || !accessTokenRef.current) return;
            const secondsLeft = (accessExpiresAtRef.current - Date.now()) / 1000;
            if (secondsLeft <= RENEW_BEFORE_EXPIRY_SECONDS) {
                renewRef.current();
            }
        };
        document.addEventListener("visibilitychange", handleVisibility);
        return () => document.removeEventListener("visibilitychange", handleVisibility);
    }, []);

    // Makes sure requests go out with a fresh access token.
    const authHeaders = async () => {
        const secondsLeft = (accessExpiresAtRef.current - Date.now()) / 1000;
        if (!accessTokenRef.current || secondsLeft <= 5) {
            await renew();
        }
        return accessTokenRef.current
            ? { Authorization: `Bearer ${accessTokenRef.current}` }
            : {};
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
            applySession(request.data);
            navigate(getSafeRedirect(redirectTo), { replace: true });
        }
    };

    const handleLogout = async (redirectTo = "/auth") => {
        try {
            await client.post("/logout");
        } catch (err) {
            console.error("Logout request failed:", err);
        }
        clearSession();
        navigate(redirectTo, { replace: true });
    };

    const getHistoryOfUser = async () => {
        const request = await client.get("/get-all-activity", {
            headers: await authHeaders(),
        });
        return request.data;
    };

    const addToUserHistory = async (meetingCode) => {
        return client.post(
            "/add-to-activity",
            { meeting_code: meetingCode },
            { headers: await authHeaders() }
        );
    };

    return (
        <AuthContext.Provider
            value={{
                userData,
                setUserData,
                isLoading,
                isAuthenticated: Boolean(userData),
                handleRegister,
                handleLogin,
                handleLogout,
                getHistoryOfUser,
                addToUserHistory,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};
