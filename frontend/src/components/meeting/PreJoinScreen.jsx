import React from "react";
import { Link } from "react-router-dom";
import { Video, VideoOff, Mic, MicOff, Settings, Volume2 } from "lucide-react";
import { initialsOf } from "../../utils/meetingFormat";

const deviceLabel = (kind) => (kind === "camera" ? "camera" : "microphone");

const issueMessageFor = (kind, issue) => {
    if (issue === "notfound") {
        return kind === "camera"
            ? "No camera detected. You can still join with audio only."
            : "No microphone detected. You can still join with video only.";
    }
    if (issue === "inuse") {
        return `Your ${deviceLabel(kind)} is being used by another app. Close it and try again.`;
    }
    if (issue === "other") {
        return `We couldn't start your ${deviceLabel(kind)}. Check it is connected and try again.`;
    }
    return "";
};

// Task 11.8 — Explains every camera/mic problem and how to fix it.
function MediaIssueNotice({ cameraIssue, micIssue, retryingMedia, onRetryMedia }) {
    const blocked = [
        cameraIssue === "denied" && "camera",
        micIssue === "denied" && "microphone",
    ].filter(Boolean);
    const otherMessages = [
        cameraIssue && cameraIssue !== "denied" && issueMessageFor("camera", cameraIssue),
        micIssue && micIssue !== "denied" && issueMessageFor("mic", micIssue),
    ].filter(Boolean);
    const joinMode = !cameraIssue
        ? "You can join with video only."
        : !micIssue
            ? "You can join with audio only."
            : "You can still join to listen only.";

    return (
        <div
            role="alert"
            className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-xs text-amber-100 space-y-2"
        >
            {blocked.length > 0 && (
                <div className="space-y-1.5">
                    <p className="font-semibold">
                        {blocked.length === 2
                            ? "Camera and microphone access is blocked."
                            : `${blocked[0] === "camera" ? "Camera" : "Microphone"} access is blocked.`}
                    </p>
                    <ol className="list-decimal list-inside space-y-0.5 text-amber-100/85">
                        <li>Click the lock or camera icon at the left of the address bar.</li>
                        <li>Set {blocked.join(" and ")} to <span className="font-semibold">Allow</span>.</li>
                        <li>Click <span className="font-semibold">Try again</span> below (or reload the page).</li>
                    </ol>
                </div>
            )}
            {otherMessages.map((msg) => (
                <p key={msg} className="font-medium">{msg}</p>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="text-amber-100/70">{joinMode}</span>
                <button
                    type="button"
                    onClick={onRetryMedia}
                    disabled={retryingMedia}
                    className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition cursor-pointer disabled:opacity-60"
                >
                    {retryingMedia ? "Trying..." : "Try again"}
                </button>
            </div>
        </div>
    );
}

function DeviceSelect({ id, icon, label, value, onChange, devices, emptyLabel, defaultLabel, labelExtra }) {
    return (
        <div className="min-w-0">
            {labelExtra ? (
                <div className="h-5 flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor={id} className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                        {icon}
                        {label}
                    </label>
                    {labelExtra}
                </div>
            ) : (
                <label htmlFor={id} className="h-5 flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
                    {icon}
                    {label}
                </label>
            )}
            <select
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                disabled={devices.length === 0}
                className="w-full truncate px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-50 cursor-pointer"
            >
                {devices.length === 0 ? (
                    <option value="">{emptyLabel}</option>
                ) : (
                    <>
                        <option value="">{defaultLabel}</option>
                        {devices.map((device) => (
                            <option key={device.deviceId} value={device.deviceId}>
                                {device.label}
                            </option>
                        ))}
                    </>
                )}
            </select>
        </div>
    );
}

const previewToggleClass = (on) =>
    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-full text-xs leading-none font-medium border backdrop-blur-sm transition cursor-pointer disabled:opacity-60 ${
        on
            ? "bg-slate-900/90 hover:bg-slate-800 text-white border-slate-700"
            : "bg-red-600 hover:bg-red-700 text-white border-red-500"
    }`;

function MeetingInfo({ preview }) {
    const participantCount = preview?.participantCount || 0;
    return (
        <div className="space-y-3 text-center md:text-left">
            <div className="space-y-1">
                <h2 className="text-2xl font-bold text-white truncate">
                    {preview?.title || "Ready to join?"}
                </h2>
                <div className="flex items-center justify-center md:justify-start gap-2 text-xs text-slate-400">
                    {preview?.host?.avatar ? (
                        <img
                            src={preview.host.avatar}
                            alt={preview.host.name}
                            className="w-5 h-5 rounded-full object-cover border border-slate-700 shrink-0"
                        />
                    ) : (
                        <span className="w-5 h-5 rounded-full bg-emerald-600/80 text-white text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
                            {initialsOf(preview?.host?.name || "H")}
                        </span>
                    )}
                    <span className="truncate">
                        Hosted by {preview?.host?.name || "Deleted user"}
                    </span>
                </div>
            </div>

            <div className="flex items-center justify-center md:justify-start gap-2.5">
                {Array.isArray(preview?.participants) && preview.participants.length > 0 && (
                    <div className="flex -space-x-2 shrink-0">
                        {preview.participants.slice(0, 5).map((p, idx) => (
                            p.avatar ? (
                                <img
                                    key={`${p.name}-${idx}`}
                                    src={p.avatar}
                                    alt={p.name}
                                    title={p.name}
                                    className="w-7 h-7 rounded-full object-cover border-2 border-slate-900"
                                />
                            ) : (
                                <span
                                    key={`${p.name}-${idx}`}
                                    title={p.name}
                                    className="w-7 h-7 rounded-full bg-slate-700 border-2 border-slate-900 text-[10px] font-semibold text-white inline-flex items-center justify-center"
                                >
                                    {initialsOf(p.name)}
                                </span>
                            )
                        ))}
                        {participantCount > 5 && (
                            <span className="w-7 h-7 rounded-full bg-slate-800 border-2 border-slate-900 text-[10px] font-semibold text-slate-300 inline-flex items-center justify-center">
                                +{participantCount - 5}
                            </span>
                        )}
                    </div>
                )}
                <span className="text-xs text-slate-300">
                    {!participantCount
                        ? "No one else is in this meeting yet"
                        : participantCount === 1
                            ? "1 person is in this meeting"
                            : `${participantCount} people are in this meeting`}
                </span>
            </div>

            <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 text-[11px]">
                {preview?.hasPassword && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30">
                        Password required
                    </span>
                )}
                {preview?.waitingRoom && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-200 border border-sky-500/30">
                        Waiting room on
                    </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                    {preview?.allowGuests === false ? "Sign-in required" : "Guests allowed"}
                </span>
            </div>
        </div>
    );
}

// Feature 11 — Pre-join green room: preview, devices, display name, password, and Join.
export default function PreJoinScreen({
    preview,
    isGuest,
    isPrivileged,
    canRename,
    waitingRoomOn,
    username,
    fallbackName,
    nameError,
    onUsernameChange,
    needsPassword,
    meetingPassword,
    passwordMessage,
    passwordBlocked,
    onMeetingPasswordChange,
    joinDisabled,
    previewReady,
    onJoin,
    onOpenSettings,
    onBackHome,
    localVideoRef,
    media,
    devices,
}) {
    const {
        mediaInsecure,
        videoAvailable,
        audioAvailable,
        previewCameraOn,
        previewCameraBusy,
        previewMicOn,
        previewMicBusy,
        previewMicLevel,
        cameraIssue,
        micIssue,
        retryingMedia,
        deviceNotice,
        onToggleCamera,
        onToggleMic,
        onRetryMedia,
    } = media;
    const {
        speakerSelectionSupported,
        cameras,
        microphones,
        speakers,
        selectedCameraId,
        selectedMicId,
        selectedSpeakerId,
        onSelectCamera,
        onSelectMic,
        onSelectSpeaker,
        testingSpeaker,
        onTestSpeaker,
    } = devices;

    const joinOnEnter = (e) => e.key === "Enter" && onJoin();

    return (
        <div className="flex flex-col items-center justify-center min-h-screen px-4 py-8">
            <div className="w-full max-w-5xl space-y-6">
                <div className="flex items-center justify-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-emerald-600 flex items-center justify-center">
                        <Video className="w-5 h-5 text-white" />
                    </div>
                    <h2 className="text-xl font-semibold text-white">Loop Talk</h2>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-8 grid gap-6 md:gap-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                    <div className="md:order-2 flex flex-col justify-center space-y-5 min-w-0">
                        <MeetingInfo preview={preview} />

                        <div className="space-y-4">
                            <div>
                                <label htmlFor="prejoin-display-name" className="block text-sm font-medium text-slate-300 mb-2">
                                    {isGuest ? "Joining as guest" : "Display name"}
                                </label>
                                <input
                                    id="prejoin-display-name"
                                    type="text"
                                    value={username}
                                    maxLength={30}
                                    onChange={(e) => onUsernameChange(e.target.value)}
                                    readOnly={isGuest || !canRename}
                                    placeholder="Enter your name"
                                    className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition read-only:opacity-70 read-only:cursor-not-allowed"
                                    onKeyDown={joinOnEnter}
                                />
                                {nameError && (
                                    <p role="alert" className="mt-1.5 text-xs text-red-400">
                                        {nameError}
                                    </p>
                                )}
                                {!isGuest && !canRename && (
                                    <p className="mt-1.5 text-xs text-slate-400">
                                        The host has disabled renaming.
                                    </p>
                                )}
                            </div>

                            {needsPassword && (
                                <div>
                                    <label htmlFor="join-meeting-password" className="block text-sm font-medium text-slate-300 mb-2">
                                        Meeting password
                                    </label>
                                    <input
                                        id="join-meeting-password"
                                        type="password"
                                        value={meetingPassword}
                                        onChange={(e) => onMeetingPasswordChange(e.target.value)}
                                        placeholder="Enter meeting password"
                                        className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition"
                                        onKeyDown={joinOnEnter}
                                    />
                                    {passwordMessage && (
                                        <p role="alert" className="mt-1.5 text-xs text-red-400">
                                            {passwordMessage}
                                        </p>
                                    )}
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={onJoin}
                                disabled={joinDisabled || passwordBlocked}
                                className="w-full px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium transition flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <Video className="w-5 h-5" />
                                {!previewReady
                                    ? "Preparing preview..."
                                    : waitingRoomOn && !isPrivileged
                                        ? "Ask to join"
                                        : "Join now"}
                            </button>

                            {isPrivileged && (
                                <button
                                    type="button"
                                    onClick={onOpenSettings}
                                    className="w-full px-6 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-medium transition flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <Settings className="w-5 h-5" />
                                    Meeting settings
                                </button>
                            )}

                            <div className="pt-1 text-center">
                                <Link
                                    to="/home"
                                    onClick={onBackHome}
                                    className="inline-flex items-center justify-center text-xs font-medium text-slate-400 hover:text-white transition"
                                >
                                    Back to Home
                                </Link>
                            </div>
                        </div>
                    </div>

                    <div className="md:order-1 space-y-4 min-w-0">
                        <div className="relative rounded-xl overflow-hidden bg-slate-800 border border-slate-700 aspect-video">
                            <video
                                ref={localVideoRef}
                                autoPlay
                                muted
                                playsInline
                                className={`w-full h-full object-cover -scale-x-100 ${previewCameraOn ? "" : "hidden"}`}
                            />
                            {!previewCameraOn && (
                                <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-800 text-slate-300">
                                    <div className="w-20 h-20 rounded-full bg-slate-700 border border-slate-600 flex items-center justify-center text-2xl font-semibold text-white">
                                        {initialsOf(username || fallbackName)}
                                    </div>
                                    <span className="text-xs text-slate-400">
                                        {videoAvailable ? "Camera is off" : "Camera unavailable"}
                                    </span>
                                </div>
                            )}
                            <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700">
                                <div className={`w-2 h-2 rounded-full ${previewCameraOn ? "bg-emerald-400 animate-pulse" : "bg-slate-500"}`}></div>
                                <span className="text-xs text-white font-medium">
                                    {previewCameraOn ? "Preview" : "Camera off"}
                                </span>
                            </div>
                            <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-2 px-3">
                                <button
                                    type="button"
                                    onClick={onToggleMic}
                                    disabled={previewMicBusy}
                                    aria-label={previewMicOn ? "Mute microphone" : "Unmute microphone"}
                                    aria-pressed={previewMicOn}
                                    className={previewToggleClass(previewMicOn)}
                                >
                                    {previewMicOn ? (
                                        <>
                                            <Mic className="w-4 h-4" />
                                            Mic on
                                        </>
                                    ) : (
                                        <>
                                            <MicOff className="w-4 h-4" />
                                            Muted
                                        </>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={onToggleCamera}
                                    disabled={previewCameraBusy}
                                    aria-label={previewCameraOn ? "Turn camera off" : "Turn camera on"}
                                    aria-pressed={previewCameraOn}
                                    className={previewToggleClass(previewCameraOn)}
                                >
                                    {previewCameraOn ? (
                                        <>
                                            <Video className="w-4 h-4" />
                                            Camera on
                                        </>
                                    ) : (
                                        <>
                                            <VideoOff className="w-4 h-4" />
                                            Camera off
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>

                        <div className="rounded-xl bg-slate-800/80 border border-slate-700 px-4 py-3 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <span className="flex items-center gap-2 font-medium text-slate-200">
                                    {previewMicOn ? (
                                        <Mic className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                        <MicOff className="w-3.5 h-3.5 text-red-400" />
                                    )}
                                    Microphone level
                                </span>
                                <span className={previewMicOn ? "text-emerald-400 font-medium" : "text-slate-400"}>
                                    {previewMicOn
                                        ? "Live"
                                        : audioAvailable
                                            ? "Muted"
                                            : "Unavailable"}
                                </span>
                            </div>
                            <div
                                role="meter"
                                aria-label="Microphone level"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={previewMicOn ? previewMicLevel : 0}
                                className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-700/80"
                            >
                                <div
                                    className={`h-full rounded-full transition-[width] duration-75 ${
                                        previewMicOn ? "bg-emerald-400" : "bg-slate-600"
                                    }`}
                                    style={{ width: `${previewMicOn ? previewMicLevel : 0}%` }}
                                />
                            </div>
                        </div>

                        {deviceNotice && (
                            <div
                                role="status"
                                className="rounded-lg bg-amber-500/15 border border-amber-500/30 px-3 py-2 text-xs text-amber-200"
                            >
                                {deviceNotice}
                            </div>
                        )}

                        {mediaInsecure ? (
                            <div
                                role="alert"
                                className="rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2.5 text-xs text-red-200"
                            >
                                <p className="font-semibold">Camera and microphone require a secure connection.</p>
                                <p className="mt-1 text-red-200/80">
                                    Open LoopTalk using an https:// address to use your camera and microphone.
                                </p>
                            </div>
                        ) : previewReady && (cameraIssue || micIssue) && (
                            <MediaIssueNotice
                                cameraIssue={cameraIssue}
                                micIssue={micIssue}
                                retryingMedia={retryingMedia}
                                onRetryMedia={onRetryMedia}
                            />
                        )}

                        <div className={`grid grid-cols-1 gap-3 items-end ${speakerSelectionSupported ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                            <DeviceSelect
                                id="prejoin-camera-select"
                                icon={<Video className="w-3.5 h-3.5 shrink-0" />}
                                label="Camera"
                                value={selectedCameraId}
                                onChange={onSelectCamera}
                                devices={cameras}
                                emptyLabel="No camera detected"
                                defaultLabel="Default camera"
                            />
                            <DeviceSelect
                                id="prejoin-mic-select"
                                icon={<Mic className="w-3.5 h-3.5 shrink-0" />}
                                label="Microphone"
                                value={selectedMicId}
                                onChange={onSelectMic}
                                devices={microphones}
                                emptyLabel="No microphone detected"
                                defaultLabel="Default microphone"
                            />
                            {speakerSelectionSupported && (
                                <DeviceSelect
                                    id="prejoin-speaker-select"
                                    icon={<Volume2 className="w-3.5 h-3.5 shrink-0" />}
                                    label="Speaker"
                                    value={selectedSpeakerId}
                                    onChange={onSelectSpeaker}
                                    devices={speakers}
                                    emptyLabel="No speaker detected"
                                    defaultLabel="Default speaker"
                                    labelExtra={(
                                        <button
                                            type="button"
                                            onClick={onTestSpeaker}
                                            disabled={testingSpeaker || speakers.length === 0}
                                            className="text-xs leading-none font-medium text-emerald-400 hover:text-emerald-300 disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                                        >
                                            {testingSpeaker ? "Playing..." : "Test speaker"}
                                        </button>
                                    )}
                                />
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
