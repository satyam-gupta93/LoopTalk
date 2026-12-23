import { useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle, Loader2, Video } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";

// Task 2.4: completes email verification from the emailed link.
// Never switches accounts if clicked while signed into a different account.
export default function VerifyEmail() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { isAuthenticated, userData, verifyEmailToken, resendVerificationEmail } = useContext(AuthContext);

    const token = searchParams.get("token") || "";
    const [status, setStatus] = useState("loading"); // "loading" | "success" | "error"
    const [verifiedEmail, setVerifiedEmail] = useState("");
    const [verifiedUserId, setVerifiedUserId] = useState("");
    const [errorMessage, setErrorMessage] = useState("");
    const [resendCooldown, setResendCooldown] = useState(0);
    const [resendNotice, setResendNotice] = useState("");
    const [isResending, setIsResending] = useState(false);

    // Guard against React StrictMode double-invoking the one-time token call.
    const verifiedOnceRef = useRef(false);

    useEffect(() => {
        if (verifiedOnceRef.current) return;
        verifiedOnceRef.current = true;

        if (!token) {
            setStatus("error");
            setErrorMessage("This link has expired or was already used");
            return;
        }

        verifyEmailToken(token)
            .then((data) => {
                setVerifiedEmail(data?.email || "");
                setVerifiedUserId(data?.verifiedUserId || "");
                setStatus("success");
            })
            .catch((err) => {
                const msg = err?.response?.data?.message;
                setStatus("error");
                setErrorMessage(msg || "This link has expired or was already used");
            });
    }, [token, verifyEmailToken]);

    useEffect(() => {
        if (resendCooldown <= 0) return undefined;
        const timer = setInterval(() => {
            setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(timer);
    }, [resendCooldown]);

    const handleRequestNewLink = async () => {
        if (!isAuthenticated) {
            navigate("/auth");
            return;
        }
        if (isResending || resendCooldown > 0) return;
        setIsResending(true);
        setResendNotice("");
        try {
            const data = await resendVerificationEmail();
            setResendCooldown(data?.retryAfterSeconds || 60);
            setResendNotice(data?.message || "Verification email sent. Please check your inbox.");
        } catch (err) {
            if (err?.sessionEnded) return;
            const data = err?.response?.data;
            if (data?.code === "RESEND_COOLDOWN" && typeof data.retryAfterSeconds === "number") {
                setResendCooldown(Math.max(1, Math.ceil(data.retryAfterSeconds)));
                setResendNotice(data.message || "Please wait before requesting another email.");
            } else {
                setResendNotice("Something went wrong. Please try again shortly.");
            }
        } finally {
            setIsResending(false);
        }
    };

    const isDifferentAccount =
        status === "success" &&
        isAuthenticated &&
        userData &&
        verifiedUserId &&
        String(userData.id) !== String(verifiedUserId);

    return (
        <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
            <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center shadow-xl">
                <div className="flex items-center justify-center gap-2.5 mb-6">
                    <div className="w-10 h-10 rounded-lg bg-emerald-600 flex items-center justify-center">
                        <Video className="w-6 h-6 text-white" />
                    </div>
                    <span className="text-2xl font-bold">Loop Talk</span>
                </div>

                {status === "loading" && (
                    <div className="py-6 flex flex-col items-center gap-3">
                        <Loader2 className="w-10 h-10 text-emerald-500 animate-spin" />
                        <p className="text-slate-300 text-sm">Verifying your email...</p>
                    </div>
                )}

                {status === "success" && (
                    <div className="space-y-4">
                        <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
                        <h1 className="text-2xl font-bold">Email verified</h1>
                        <p className="text-slate-300 text-sm">
                            {verifiedEmail ? (
                                <>
                                    <span className="font-semibold text-white">{verifiedEmail}</span> has been verified.
                                </>
                            ) : (
                                "Your email address has been verified."
                            )}
                        </p>
                        {isDifferentAccount && (
                            <p className="text-xs text-slate-400 bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                                You are currently signed in as <span className="text-white font-medium">{userData.username}</span>. Your active account was not switched.
                            </p>
                        )}
                        <button
                            type="button"
                            onClick={() => navigate(isAuthenticated ? "/home" : "/auth", { replace: true })}
                            className="w-full mt-2 py-3 px-6 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition cursor-pointer"
                        >
                            {isAuthenticated ? "Go to Home" : "Sign In"}
                        </button>
                    </div>
                )}

                {status === "error" && (
                    <div className="space-y-4">
                        <XCircle className="w-14 h-14 text-red-400 mx-auto" />
                        <h1 className="text-2xl font-bold">Verification failed</h1>
                        <p className="text-slate-300 text-sm">{errorMessage}</p>
                        {resendNotice && (
                            <p className="text-xs text-emerald-400">{resendNotice}</p>
                        )}
                        <button
                            type="button"
                            onClick={handleRequestNewLink}
                            disabled={isResending || resendCooldown > 0}
                            className="w-full mt-2 py-3 px-6 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-700 disabled:text-slate-300 disabled:cursor-not-allowed text-white font-medium transition cursor-pointer"
                        >
                            {isResending
                                ? "Sending..."
                                : resendCooldown > 0
                                    ? `Resend in ${resendCooldown}s`
                                    : isAuthenticated
                                        ? "Request a new link"
                                        : "Sign in to request a new link"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
