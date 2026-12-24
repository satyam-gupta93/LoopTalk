import React, { useContext, useEffect, useState } from "react";
import { AuthContext } from "../contexts/AuthContext";

const MAX_TITLE_LENGTH = 100;
const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_LENGTH = 32;

const generateSixDigitPasscode = () => {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(arr[0] % 1000000).padStart(6, "0");
  }
  return String(Math.floor(Math.random() * 1000000)).padStart(6, "0");
};

const copyText = async (text) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(textarea);
  return ok;
};

const ToggleRow = ({ id, label, description, checked, onChange, disabled }) => (
  <label
    htmlFor={id}
    className="flex items-center justify-between gap-4 py-2.5 cursor-pointer select-none"
  >
    <div>
      <div className="text-sm font-medium text-slate-900">{label}</div>
      {description && <div className="text-xs text-slate-500">{description}</div>}
    </div>
    <input
      id={id}
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      disabled={disabled}
      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 cursor-pointer"
    />
  </label>
);

export default function CreateMeetingModal({ isOpen, onClose, onStartMeeting }) {
  const { userData, createMeeting } = useContext(AuthContext);
  const defaultTitle = `${userData?.name || userData?.username || "My"}'s meeting`.slice(
    0,
    MAX_TITLE_LENGTH
  );

  const [title, setTitle] = useState(defaultTitle);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [allowGuests, setAllowGuests] = useState(true);
  const [muteOnEntry, setMuteOnEntry] = useState(false);
  const [cameraOffOnEntry, setCameraOffOnEntry] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [submittingAction, setSubmittingAction] = useState(null); // "start" | "copy" | null
  const [createdMeeting, setCreatedMeeting] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(defaultTitle);
    setPassword("");
    setShowPassword(false);
    setWaitingRoom(false);
    setAllowGuests(true);
    setMuteOnEntry(false);
    setCameraOffOnEntry(false);
    setFieldErrors({});
    setServerError("");
    setSubmittingAction(null);
    setCreatedMeeting(null);
    setCopied(false);
  }, [isOpen, defaultTitle]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (event) => {
      if (event.key === "Escape" && !submittingAction) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen, submittingAction, onClose]);

  if (!isOpen) return null;

  const validate = () => {
    const errors = {};
    const trimmedTitle = title.trim();
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      errors.title = `Title must be at most ${MAX_TITLE_LENGTH} characters.`;
    }
    const trimmedPassword = password.trim();
    if (
      trimmedPassword.length > 0 &&
      (trimmedPassword.length < MIN_PASSWORD_LENGTH ||
        trimmedPassword.length > MAX_PASSWORD_LENGTH)
    ) {
      errors.password = `Password must be ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters.`;
    }
    return errors;
  };

  const handleSubmit = async (action) => {
    if (submittingAction) return;
    setServerError("");
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmittingAction(action);
    try {
      const payload = {
        title: title.trim() || defaultTitle,
        password: password.trim() || undefined,
        settings: {
          waitingRoom,
          allowGuests,
          muteOnEntry,
          cameraOffOnEntry,
        },
      };

      const data = await createMeeting(payload);
      const meeting = data?.meeting;
      if (!meeting?.code) {
        setServerError("Could not create a meeting right now. Please try again.");
        return;
      }

      if (action === "start") {
        onStartMeeting(meeting);
        return;
      }

      setCreatedMeeting(meeting);
      try {
        await copyText(meeting.shareUrl);
        setCopied(true);
      } catch {
        setCopied(false);
      }
    } catch (err) {
      if (err?.sessionEnded) return;
      const responseErrors = err?.response?.data?.errors;
      if (responseErrors && typeof responseErrors === "object") {
        setFieldErrors(responseErrors);
      }
      const message =
        err?.response?.data?.message ||
        (!err?.response
          ? "You appear to be offline. Please try again."
          : "Something went wrong. Please try again shortly.");
      setServerError(message);
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleCopyAgain = async () => {
    if (!createdMeeting?.shareUrl) return;
    try {
      await copyText(createdMeeting.shareUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-meeting-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submittingAction) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="create-meeting-modal-title" className="text-lg font-bold text-slate-900">
            {createdMeeting ? "Meeting ready to share" : "Create meeting with settings"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(submittingAction)}
            aria-label="Close"
            className="text-slate-400 hover:text-slate-600 text-2xl leading-none cursor-pointer disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {createdMeeting ? (
          <div className="p-6 space-y-5">
            <p className="text-sm text-slate-600">
              {copied
                ? "The meeting link has been copied to your clipboard."
                : "Your meeting is created. Copy the link below to share it."}
            </p>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div className="text-sm font-semibold text-slate-900">{createdMeeting.title}</div>
              <div className="text-xs text-slate-500">
                Code: <span className="font-mono font-semibold text-slate-800">{createdMeeting.code}</span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  readOnly
                  value={createdMeeting.shareUrl}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-700"
                />
                <button
                  type="button"
                  onClick={handleCopyAgain}
                  className="px-3.5 py-2 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold cursor-pointer transition"
                >
                  {copied ? "Copied" : "Copy link"}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer transition"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => onStartMeeting(createdMeeting)}
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer transition"
              >
                Start now
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit("start");
            }}
            className="p-6 space-y-5"
          >
            {serverError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {serverError}
              </div>
            )}

            {/* Title */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="meeting-title" className="text-sm font-medium text-slate-800">
                  Meeting title
                </label>
                <span className="text-xs text-slate-400">
                  {title.trim().length}/{MAX_TITLE_LENGTH}
                </span>
              </div>
              <input
                id="meeting-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (fieldErrors.title) {
                    setFieldErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
                maxLength={MAX_TITLE_LENGTH + 20}
                disabled={Boolean(submittingAction)}
                placeholder={defaultTitle}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
              />
              {fieldErrors.title && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.title}</p>
              )}
            </div>

            {/* Password (optional) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="meeting-password" className="text-sm font-medium text-slate-800">
                  Meeting password <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateSixDigitPasscode());
                    setShowPassword(true);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  disabled={Boolean(submittingAction)}
                  className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 cursor-pointer disabled:opacity-50"
                >
                  Generate 6-digit
                </button>
              </div>
              <div className="relative">
                <input
                  id="meeting-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  disabled={Boolean(submittingAction)}
                  placeholder="4–32 characters"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-16 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>
              )}
            </div>

            {/* Entry Settings */}
            <div className="divide-y divide-slate-100 border-t border-b border-slate-200">
              <ToggleRow
                id="setting-waiting-room"
                label="Waiting room"
                description="Host must admit participants before they join"
                checked={waitingRoom}
                onChange={setWaitingRoom}
                disabled={Boolean(submittingAction)}
              />
              <ToggleRow
                id="setting-allow-guests"
                label="Allow guests"
                description="People without a LoopTalk account can join with a display name"
                checked={allowGuests}
                onChange={setAllowGuests}
                disabled={Boolean(submittingAction)}
              />
              <ToggleRow
                id="setting-mute-on-entry"
                label="Mute participants on entry"
                description="Participants join with their microphone muted"
                checked={muteOnEntry}
                onChange={setMuteOnEntry}
                disabled={Boolean(submittingAction)}
              />
              <ToggleRow
                id="setting-camera-off-on-entry"
                label="Camera off on entry"
                description="Participants join with their camera turned off"
                checked={cameraOffOnEntry}
                onChange={setCameraOffOnEntry}
                disabled={Boolean(submittingAction)}
              />
            </div>

            {/* Actions */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => handleSubmit("copy")}
                disabled={Boolean(submittingAction)}
                className="px-5 py-2.5 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-60 disabled:cursor-not-allowed text-sm font-semibold cursor-pointer transition"
              >
                {submittingAction === "copy" ? "Creating..." : "Copy link"}
              </button>
              <button
                type="submit"
                disabled={Boolean(submittingAction)}
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold cursor-pointer transition"
              >
                {submittingAction === "start" ? "Starting..." : "Start now"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
