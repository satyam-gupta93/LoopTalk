import { useContext, useEffect, useState } from "react";
import { Mail, Loader2 } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";

// Task 2.3: shown on every page until the user verifies their email.
// Resend is allowed at most once per minute with a live countdown.
export default function VerifyEmailBanner() {
    const { isAuthenticated, userData, resendVerificationEmail } = useContext(AuthContext);
    const [cooldown, setCooldown] = useState(0);
    const [isSending, setIsSending] = useState(false);
    const [statusMessage, setStatusMessage] = useState("");
    const [isError, setIsError] = useState(false);

    useEffect(() => {
        if (cooldown <= 0) return undefined;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    if (!isAuthenticated || !userData || userData.emailVerified) {
        return null;
    }

    const handleResend = async () => {
        if (isSending || cooldown > 0) return;
        setIsSending(true);
        setStatusMessage("");
        setIsError(false);

        try {
            const data = await resendVerificationEmail();
            setCooldown(data?.retryAfterSeconds || 60);
            setStatusMessage(data?.message || "Verification email sent.");
        } catch (err) {
            if (err?.sessionEnded) return;
            const data = err?.response?.data;
            if (data?.code === "RESEND_COOLDOWN" && typeof data.retryAfterSeconds === "number") {
                setCooldown(Math.max(1, Math.ceil(data.retryAfterSeconds)));
                setIsError(true);
                setStatusMessage(data.message || "Please wait before requesting another email.");
            } else {
                setIsError(true);
                setStatusMessage("Something went wrong. Please try again shortly.");
            }
        } finally {
            setIsSending(false);
        }
    };

    return (
        <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-2xl rounded-xl border border-amber-500/40 bg-slate-900/95 backdrop-blur-md px-4 py-3 text-white shadow-xl"
        >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-3">
                    <Mail className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                    <div className="text-sm">
                        <p className="font-medium text-amber-100">
                            Please verify your email
                            {userData.email ? (
                                <span className="text-slate-300 font-normal"> ({userData.email})</span>
                            ) : null}
                        </p>
                        {statusMessage && (
                            <p className={`text-xs mt-0.5 ${isError ? "text-red-400" : "text-emerald-400"}`}>
                                {statusMessage}
                            </p>
                        )}
                    </div>
                </div>

                <button
                    type="button"
                    onClick={handleResend}
                    disabled={isSending || cooldown > 0}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-300 disabled:cursor-not-allowed px-3.5 py-1.5 text-sm font-medium text-slate-950 transition cursor-pointer"
                >
                    {isSending ? (
                        <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Sending...
                        </>
                    ) : cooldown > 0 ? (
                        `Resend in ${cooldown}s`
                    ) : (
                        "Resend email"
                    )}
                </button>
            </div>
        </div>
    );
}
