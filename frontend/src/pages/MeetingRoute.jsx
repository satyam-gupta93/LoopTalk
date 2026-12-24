import React, { useContext, useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { AuthContext } from "../contexts/AuthContext";
import { extractMeetingCode } from "../utils/meetingCode";
import { clearStoredGuestPass, fetchMeetingPreview, getStoredGuestPass } from "../utils/meetingApi";
import GuestJoinForm from "../components/GuestJoinForm";
import VideoMeet from "./VideoMeet";

const StatusCard = ({ title, subtitle, action }) => (
  <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
    <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 shadow-lg p-8 text-center space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      {subtitle && <p className="text-sm text-slate-600">{subtitle}</p>}
      <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
        {action}
        <Link
          to="/home"
          className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition"
        >
          Back to Home
        </Link>
      </div>
    </div>
  </div>
);

const PreviewBanner = ({ preview }) => {
  if (!preview) return null;
  const hostInitial = (preview.host?.name || "H").trim().charAt(0).toUpperCase();

  return (
    <div className="bg-slate-900 text-white border-b border-slate-800 px-4 py-3">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {preview.host?.avatar ? (
            <img
              src={preview.host.avatar}
              alt={preview.host.name}
              className="h-9 w-9 rounded-full object-cover border border-slate-700 shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-emerald-600 flex items-center justify-center text-sm font-bold shrink-0">
              {hostInitial}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{preview.title}</div>
            <div className="text-xs text-slate-400">
              Hosted by {preview.host?.name || "Deleted user"} •{" "}
              {preview.participantCount === 1
                ? "1 person inside"
                : `${preview.participantCount} people inside`}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {preview.hasPassword && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/30">
              Password required
            </span>
          )}
          {preview.waitingRoom && (
            <span className="px-2.5 py-1 rounded-full bg-sky-500/20 text-sky-200 border border-sky-500/30">
              Waiting room on
            </span>
          )}
          <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {preview.allowGuests ? "Guests allowed" : "Sign-in required"}
          </span>
        </div>
      </div>
    </div>
  );
};

// Tasks 5.3, 5.4, 5.5 — Validates meeting code, runs pre-join preview checks, and supports host "Start again".
export default function MeetingRoute() {
  const { url } = useParams();
  const location = useLocation();
  const { userData, isLoading: authLoading, restartMeeting } = useContext(AuthContext);

  const code = extractMeetingCode(url || "");
  const needsNormalization = Boolean(code && (url !== code || location.search || location.hash));

  const [loading, setLoading] = useState(Boolean(code && !needsNormalization));
  const [preview, setPreview] = useState(location.state?.preview || null);
  const [errorCode, setErrorCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [errorSubtitle, setErrorSubtitle] = useState("");
  const [retryUntil, setRetryUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [restarting, setRestarting] = useState(false);
  const [guestPass, setGuestPass] = useState(() => (code ? getStoredGuestPass(code) : null));
  const [guestError, setGuestError] = useState("");

  // Task 8.5 — Live countdown for the 1-minute "Try again" block after being denied.
  useEffect(() => {
    if (!retryUntil || retryUntil <= Date.now()) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= retryUntil) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [retryUntil]);

  // Task 6.1 — The server refused this connection; send the user back to the right entry screen.
  const handleJoinRejected = ({ code: rejectCode, message, customMessage = "", retryAfterMs = 0 } = {}) => {
    // Waiting-room outcomes keep the guest pass so the person can ask again.
    if (rejectCode !== "WAITING_ROOM_DENIED" && rejectCode !== "WAITING_ROOM_EXPIRED") {
      clearStoredGuestPass(code);
      setGuestPass(null);
    }
    if (rejectCode === "SIGN_IN_REQUIRED") {
      setPreview((prev) => (prev ? { ...prev, allowGuests: false } : prev));
    } else if (rejectCode === "GUEST_PASS_INVALID") {
      setGuestError(message);
    } else {
      setErrorCode(rejectCode || "");
      setErrorMessage(message || "Something went wrong. Please try again shortly.");
      setErrorSubtitle(customMessage || "");
      setRetryUntil(retryAfterMs > 0 ? Date.now() + retryAfterMs : 0);
    }
  };

  const loadPreview = async (targetCode) => {
    setLoading(true);
    setErrorCode("");
    setErrorMessage("");
    const res = await fetchMeetingPreview(targetCode);
    if (res.ok) {
      setPreview(res.preview);
    } else {
      setPreview(res.preview);
      setErrorCode(res.code || "");
      setErrorMessage(res.message);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!code || needsNormalization) return;
    let active = true;
    setLoading(true);
    setErrorCode("");
    setErrorMessage("");

    fetchMeetingPreview(code).then((res) => {
      if (!active) return;
      if (res.ok) {
        setPreview(res.preview);
      } else {
        setPreview(res.preview);
        setErrorCode(res.code || "");
        setErrorMessage(res.message);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [code, needsNormalization]);

  if (!code) {
    return (
      <StatusCard
        title="Invalid meeting code."
        subtitle="Check the code or link you entered and try again. Meeting codes look like abc-defg-hij."
      />
    );
  }

  if (needsNormalization) {
    return <Navigate to={`/${code}`} replace state={location.state} />;
  }

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">Checking meeting...</div>
      </div>
    );
  }

  const isHost =
    Boolean(userData?.id) &&
    Boolean(preview?.hostId) &&
    String(userData.id) === String(preview.hostId);
  const isCoHost =
    Boolean(userData?.id) &&
    (preview?.coHostIds || []).map(String).includes(String(userData.id));
  const isReturningCreator =
    Boolean(userData?.id) &&
    Boolean(preview?.returningCreatorId) &&
    String(userData.id) === String(preview.returningCreatorId);
  // Host, co-hosts, and a creator about to reclaim host bypass the meeting lock.
  const lockBypassed = errorCode === "MEETING_LOCKED" && (isHost || isCoHost || isReturningCreator);

  if (errorMessage && !lockBypassed) {

    const handleRestart = async () => {
      if (restarting) return;
      setRestarting(true);
      try {
        await restartMeeting(code);
        await loadPreview(code);
      } catch (err) {
        if (err?.sessionEnded) return;
        setErrorMessage(
          err?.response?.data?.message || "Could not restart this meeting. Please try again."
        );
      } finally {
        setRestarting(false);
      }
    };

    const remainingSec = retryUntil > nowMs ? Math.ceil((retryUntil - nowMs) / 1000) : 0;
    const formatCooldown = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

    return (
      <StatusCard
        title={errorMessage}
        subtitle={errorSubtitle || undefined}
        action={
          errorCode === "MEETING_ENDED" && isHost ? (
            <button
              type="button"
              onClick={handleRestart}
              disabled={restarting}
              className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer"
            >
              {restarting ? "Starting..." : "Start again"}
            </button>
          ) : errorCode === "WAITING_ROOM_DENIED" ? (
            <button
              type="button"
              disabled={remainingSec > 0}
              onClick={() => {
                setErrorCode("");
                setErrorMessage("");
                setErrorSubtitle("");
                setRetryUntil(0);
              }}
              className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition cursor-pointer"
            >
              {remainingSec > 0 ? `Try again in ${formatCooldown(remainingSec)}` : "Try again"}
            </button>
          ) : errorCode === "WAITING_ROOM_EXPIRED" ? (
            <button
              type="button"
              onClick={() => {
                setErrorCode("");
                setErrorMessage("");
                setErrorSubtitle("");
              }}
              className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition cursor-pointer"
            >
              Ask again
            </button>
          ) : null
        }
      />
    );
  }

  if (!userData) {
    const next = encodeURIComponent(`/${code}`);

    if (preview && preview.allowGuests === false) {
      return (
        <StatusCard
          title="Sign in to join this meeting"
          subtitle="The host only allows people with a LoopTalk account."
          action={
            <>
              <Link
                to={`/auth?next=${next}`}
                className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition"
              >
                Sign In
              </Link>
              <Link
                to={`/auth?mode=signup&next=${next}`}
                className="inline-flex items-center justify-center px-6 py-3 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-sm font-semibold transition"
              >
                Sign Up
              </Link>
            </>
          }
        />
      );
    }

    if (!guestPass) {
      return (
        <GuestJoinForm
          key={guestError}
          meetingCode={code}
          meetingTitle={preview?.title}
          initialError={guestError}
          onJoined={(pass) => {
            setGuestError("");
            setGuestPass(pass);
          }}
        />
      );
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <PreviewBanner preview={preview} />
      <div className="flex-1">
        <VideoMeet
          key={code}
          meetingCode={code}
          initialPreview={preview}
          guest={userData ? null : guestPass}
          onJoinRejected={handleJoinRejected}
        />
      </div>
    </div>
  );
}
