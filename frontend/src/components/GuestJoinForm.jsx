import React, { useState } from "react";
import { Link } from "react-router-dom";
import { requestGuestPass } from "../utils/meetingApi";

const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 30;
const IMPERSONATION_PATTERN =
  /[([{<]\s*(host|co[\s-]?host|cohost|moderator|admin|administrator|organi[sz]er|owner)\s*[)\]}>]/i;

const validateName = (value) => {
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) return "Please enter a display name.";
  if (name.length < MIN_NAME_LENGTH || name.length > MAX_NAME_LENGTH) {
    return `Display name must be ${MIN_NAME_LENGTH}–${MAX_NAME_LENGTH} characters.`;
  }
  if (IMPERSONATION_PATTERN.test(name)) {
    return 'Display name can\'t include labels like "(Host)".';
  }
  return "";
};

// Task 6.1 — Visitors without an account enter a display name to get a guest pass for this meeting.
export default function GuestJoinForm({ meetingCode, meetingTitle, initialError = "", onJoined }) {
  const [displayName, setDisplayName] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState(initialError);
  const [submitting, setSubmitting] = useState(false);
  const next = encodeURIComponent(`/${meetingCode}`);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    const validationError = validateName(displayName);
    setFieldError(validationError);
    if (validationError) return;

    setSubmitting(true);
    const res = await requestGuestPass(meetingCode, displayName.replace(/\s+/g, " ").trim());
    setSubmitting(false);

    if (res.ok) {
      onJoined(res.pass);
      return;
    }
    if (res.fieldError) {
      setFieldError(res.fieldError);
    } else {
      setError(res.message);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 shadow-lg p-8 space-y-6">
        <div className="text-center space-y-1">
          <h1 className="text-2xl font-bold text-slate-900">Join as a guest</h1>
          {meetingTitle && <p className="text-sm text-slate-600">{meetingTitle}</p>}
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="guest-display-name" className="block text-sm font-medium text-slate-800 mb-1">
              Your name
            </label>
            <input
              id="guest-display-name"
              type="text"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (fieldError) setFieldError("");
              }}
              maxLength={MAX_NAME_LENGTH + 10}
              placeholder="How others will see you"
              autoFocus
              disabled={submitting}
              aria-invalid={Boolean(fieldError)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
            />
            {fieldError && <p className="mt-1 text-xs text-red-600">{fieldError}</p>}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition cursor-pointer"
          >
            {submitting ? "Joining..." : "Continue as guest"}
          </button>
        </form>

        <p className="text-center text-sm text-slate-600">
          Have an account?{" "}
          <Link to={`/auth?next=${next}`} className="font-semibold text-emerald-600 hover:text-emerald-700">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
