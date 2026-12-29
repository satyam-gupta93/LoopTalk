import React, { useContext, useEffect, useState } from "react";
import { X } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";
import { formatMeetingInvite } from "../utils/meetingInvite";

const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_LENGTH = 32;

// Task 9.10 — Lock meeting and the 4 participant permission toggles live in the Host tools
// control-bar menu, so they are not duplicated here in Meeting settings.
const ENTRY_SETTINGS = [
  { key: "waitingRoom", label: "Waiting room", description: "Admit people before they join" },
  { key: "allowGuests", label: "Allow guests", description: "People without an account can join" },
  { key: "muteOnEntry", label: "Mute on entry", description: "Participants join muted" },
  { key: "cameraOffOnEntry", label: "Camera off on entry", description: "Participants join with camera off" },
];

const generateSixDigitPasscode = () => {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1000000).padStart(6, "0");
};

const errorMessageOf = (err) =>
  err?.response?.data?.errors?.password ||
  err?.response?.data?.message ||
  (!err?.response
    ? "You appear to be offline. Please try again."
    : "Something went wrong. Please try again shortly.");

const DIALOG_THEME = {
  heading: "text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1",
  muted: "text-slate-400",
  card: "border-slate-700 bg-slate-800/60",
  cardLabel: "uppercase tracking-wide text-slate-500",
  input: "bg-slate-800 border-slate-700 text-white placeholder-slate-500 focus:ring-2 focus:ring-emerald-600",
  primary: "rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold",
  link: "text-emerald-400 hover:text-emerald-300",
  linkAlt: "text-sky-400 hover:text-sky-300",
};

const IN_CALL_THEME = {
  heading: "text-sm font-medium text-[#e3e3e3]",
  muted: "text-[#9aa0a6]",
  card: "border-[#444746] bg-[#282a2c]",
  cardLabel: "text-[#9aa0a6]",
  input: "bg-[#282a2c] border-[#444746] text-[#e3e3e3] placeholder-[#9aa0a6] focus:border-[#a8c7fa]",
  primary: "rounded-full bg-[#a8c7fa] hover:bg-[#c2d7fb] text-[#062e6f] font-medium",
  link: "text-[#a8c7fa] hover:text-[#c2d7fb]",
  linkAlt: "text-[#a8c7fa] hover:text-[#c2d7fb]",
};

// Task 5.6 — Host and co-host controls for entry and participation rules.
// `embedded` renders only the password controls, for the General tab of the in-call Settings.
export default function MeetingSettingsPanel({
  isOpen,
  onClose,
  meetingCode,
  meetingTitle = "LoopTalk Meeting",
  settings,
  hasPassword,
  isHost,
  onSaved,
  embedded = false,
}) {
  const theme = embedded ? IN_CALL_THEME : DIALOG_THEME;
  const { updateMeetingSettings, endMeeting, getMeetingPassword } = useContext(AuthContext);
  const [savingKey, setSavingKey] = useState(null);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [ending, setEnding] = useState(false);
  // Task 10.2 — Current password, visible only to host & co-hosts (this panel is privileged-only).
  const [currentPassword, setCurrentPassword] = useState(null);
  const [passcodeLink, setPasscodeLink] = useState(null);
  const [currentPasswordViewable, setCurrentPasswordViewable] = useState(true);
  const [revealCurrent, setRevealCurrent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [passwordVersion, setPasswordVersion] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    setPassword("");
    setPasswordError("");
    setShowPassword(false);
    setRevealCurrent(false);
    setCopied(false);
    setCopiedLink(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !hasPassword) {
      setCurrentPassword(null);
      setPasscodeLink(null);
      setCurrentPasswordViewable(true);
      return;
    }
    let active = true;
    getMeetingPassword(meetingCode)
      .then((data) => {
        if (!active) return;
        setCurrentPassword(data?.password || null);
        setPasscodeLink(data?.passcodeLink || null);
        setCurrentPasswordViewable(data?.viewable !== false);
      })
      .catch(() => {
        if (!active) return;
        setCurrentPassword(null);
        setPasscodeLink(null);
        setCurrentPasswordViewable(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, hasPassword, meetingCode, passwordVersion]);

  const handleCopyCurrent = async () => {
    if (!currentPassword) return;
    try {
      await navigator.clipboard.writeText(currentPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy the password.");
    }
  };

  const handleCopyPasscodeLink = async () => {
    if (!passcodeLink) return;
    try {
      await navigator.clipboard.writeText(passcodeLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setError("Could not copy the invite link.");
    }
  };

  // Task 10.6 — Copy ready-to-paste meeting invitation (password & passcode link included only when set).
  const handleCopyInvite = async () => {
    const inviteText = formatMeetingInvite({
      title: meetingTitle,
      code: meetingCode,
      password: hasPassword ? currentPassword : null,
      passcodeLink: hasPassword ? passcodeLink : null,
    });
    try {
      await navigator.clipboard.writeText(inviteText);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setError("Could not copy the invite.");
    }
  };

  if (!isOpen) return null;

  const save = async (key, payload) => {
    setSavingKey(key);
    setError("");
    try {
      const data = await updateMeetingSettings(meetingCode, payload);
      if (data?.meeting) onSaved(data.meeting);
      if (key === "password") {
        setRevealCurrent(false);
        setPasswordVersion((v) => v + 1);
      }
      return true;
    } catch (err) {
      if (err?.sessionEnded) return false;
      if (key === "password") {
        setPasswordError(errorMessageOf(err));
      } else {
        setError(errorMessageOf(err));
      }
      return false;
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggle = (key) => save(key, { settings: { [key]: !settings[key] } });

  const handleSetPassword = async () => {
    const trimmed = password.trim();
    if (trimmed.length < MIN_PASSWORD_LENGTH || trimmed.length > MAX_PASSWORD_LENGTH) {
      setPasswordError(`Password must be ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters.`);
      return;
    }
    setPasswordError("");
    if (await save("password", { password: trimmed })) {
      setPassword("");
    }
  };

  const handleRemovePassword = async () => {
    setPasswordError("");
    await save("password", { password: null });
  };

  const handleEndForAll = async () => {
    if (ending) return;
    if (!window.confirm("End this meeting for everyone?")) return;
    setEnding(true);
    setError("");
    try {
      await endMeeting(meetingCode);
    } catch (err) {
      if (err?.sessionEnded) return;
      setError(errorMessageOf(err));
      setEnding(false);
    }
  };

  const renderToggle = ({ key, label, description }) => (
    <label
      key={key}
      className="flex items-center justify-between gap-4 py-2.5 cursor-pointer select-none"
    >
      <div>
        <div className="text-sm font-medium text-white">{label}</div>
        <div className="text-xs text-slate-400">{description}</div>
      </div>
      <input
        type="checkbox"
        checked={Boolean(settings[key])}
        onChange={() => handleToggle(key)}
        disabled={savingKey !== null}
        className="h-4 w-4 accent-emerald-600 cursor-pointer disabled:cursor-wait"
      />
    </label>
  );

  const passwordSection = (
    <section>
      <h3 className={theme.heading}>Password</h3>
      <p className={`text-xs mb-2 ${theme.muted}`}>
        {hasPassword ? "A password is required to join." : "No password is set."}
      </p>
      {hasPassword && (
        <div className={`mb-3 flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${theme.card}`}>
          <div className="min-w-0">
            <div className={`text-[11px] ${theme.cardLabel}`}>Current password</div>
            {currentPasswordViewable ? (
              <div className="font-mono text-sm text-white truncate">
                {currentPassword === null
                  ? "Loading..."
                  : revealCurrent
                    ? currentPassword
                    : "•".repeat(Math.min(currentPassword.length, 12))}
              </div>
            ) : (
              <div className="text-xs text-amber-300">
                Can't be shown. Set a new password to view it here.
              </div>
            )}
          </div>
          {currentPasswordViewable && currentPassword !== null && (
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setRevealCurrent((prev) => !prev)}
                className="text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                {revealCurrent ? "Hide" : "Show"}
              </button>
              <button
                type="button"
                onClick={handleCopyCurrent}
                className={`text-xs font-semibold cursor-pointer ${theme.link}`}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (passwordError) setPasswordError("");
            }}
            placeholder={hasPassword ? "New password" : "4–32 characters"}
            disabled={savingKey !== null}
            className={`w-full px-3 py-2 pr-14 border rounded-lg text-sm focus:outline-none ${theme.input}`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        <button
          type="button"
          onClick={handleSetPassword}
          disabled={savingKey !== null || !password.trim()}
          className={`px-4 py-2 disabled:opacity-50 text-sm cursor-pointer ${theme.primary}`}
        >
          {savingKey === "password" ? "Saving..." : hasPassword ? "Change" : "Set"}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => {
            setPassword(generateSixDigitPasscode());
            setShowPassword(true);
            setPasswordError("");
          }}
          disabled={savingKey !== null}
          className={`text-xs font-semibold cursor-pointer ${theme.link}`}
        >
          Generate 6-digit
        </button>
        {hasPassword && passcodeLink && (
          <button
            type="button"
            onClick={handleCopyPasscodeLink}
            disabled={savingKey !== null}
            className={`text-xs font-semibold cursor-pointer ${theme.linkAlt}`}
          >
            {copiedLink ? "Passcode link copied" : "Copy passcode link"}
          </button>
        )}
        {hasPassword && (
          <button
            type="button"
            onClick={handleRemovePassword}
            disabled={savingKey !== null}
            className="text-xs font-semibold text-red-400 hover:text-red-300 cursor-pointer"
          >
            Remove password
          </button>
        )}
      </div>
      {passwordError && <p className="mt-1 text-xs text-red-400">{passwordError}</p>}
    </section>
  );

  if (embedded) {
    return (
      <div>
        {error && (
          <p role="alert" className="mb-2 text-xs text-red-400">
            {error}
          </p>
        )}
        {passwordSection}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meeting-settings-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <h2 id="meeting-settings-title" className="text-lg font-bold text-white">
            Meeting settings
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyInvite}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-emerald-400 transition cursor-pointer"
            >
              {copiedInvite ? "Invite copied" : "Copy invite"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 hover:bg-slate-800 rounded-lg transition cursor-pointer"
            >
              <X className="w-5 h-5 text-slate-400" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}

          {passwordSection}

          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Entry</h3>
            <div className="divide-y divide-slate-800">{ENTRY_SETTINGS.map(renderToggle)}</div>
          </section>
        </div>

        {isHost && (
          <div className="p-4 border-t border-slate-800">
            <button
              type="button"
              onClick={handleEndForAll}
              disabled={ending}
              className="w-full px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {ending ? "Ending..." : "End meeting for everyone"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
