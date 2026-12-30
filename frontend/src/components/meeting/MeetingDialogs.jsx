import React from "react";
import { Brush, ChartColumn, Volume2, X } from "lucide-react";
import RaisedHandBadge from "./RaisedHandBadge";

const OVERLAY_CLASS = "fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4";

const CloseButton = ({ onClick }) => (
    <button
        type="button"
        onClick={onClick}
        aria-label="Close"
        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
    >
        <X className="w-4 h-4" />
    </button>
);

export function ReconnectingBanner() {
    return (
        <div
            role="status"
            className="bg-sky-500/20 border-b border-sky-500/40 text-sky-200 px-4 py-2 text-sm text-center font-medium"
        >
            Reconnecting...
        </div>
    );
}

// Task 16.4 / 16.5 — Persistent presenter banner with Stop button, audio-shared badge, and mirror-effect warning.
export function PresenterBanner({ hasAudio = false, isMirroringSelfTab, onStop }) {
    return (
        <div
            role="status"
            className="bg-emerald-600/20 border-b border-emerald-500/40 text-emerald-100 px-4 py-2 text-sm"
        >
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-2 font-semibold text-white">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        You are sharing your screen
                    </span>
                    {hasAudio && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-xs font-medium">
                            <Volume2 className="w-3.5 h-3.5" />
                            Audio shared
                        </span>
                    )}
                    {isMirroringSelfTab && (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-medium">
                            Sharing this tab can cause a mirror effect. Share another window instead.
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={onStop}
                    className="px-3.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition cursor-pointer shrink-0"
                >
                    Stop sharing
                </button>
            </div>
        </div>
    );
}

// Task 16.4 — Compact self-preview of the shared screen (bottom-left, opposite the camera self-view).
export function ScreenSharePreview({ stream }) {
    if (!stream) return null;
    return (
        <div className="absolute bottom-24 left-4 w-44 h-28 sm:w-56 sm:h-36 rounded-xl overflow-hidden bg-black border-2 border-emerald-500/60 shadow-2xl z-20">
            <video
                ref={(el) => {
                    if (el && el.srcObject !== stream) {
                        el.srcObject = stream;
                    }
                }}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-contain bg-black"
            />
            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-slate-900/90 border border-emerald-500/40 text-[11px] font-medium text-emerald-200">
                Your screen
            </div>
        </div>
    );
}

// Task 15.7 — Same meeting already open in another tab of this browser.
export function DuplicateTabBanner({ onLeave, onDismiss }) {
    return (
        <div
            role="alert"
            className="bg-amber-500/15 border-b border-amber-500/40 text-amber-200 px-4 py-2.5 text-sm"
        >
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
                <span>
                    You already have this meeting open in another tab. Having two tabs open can cause echo.
                </span>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onLeave}
                        className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold transition cursor-pointer"
                    >
                        Leave this tab
                    </button>
                    <button
                        type="button"
                        onClick={onDismiss}
                        className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
                    >
                        Dismiss
                    </button>
                </div>
            </div>
        </div>
    );
}

// Task 8.2 — Arrival pop-up for host & co-hosts.
export function WaitingRoomAlert({ alert, waitingCount, onAdmit, onView, onDismiss }) {
    return (
        <div
            role="alert"
            className="fixed top-4 right-4 z-[75] w-80 bg-slate-900 border border-amber-500/40 rounded-2xl p-4 shadow-2xl space-y-3"
        >
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                        Waiting room
                    </p>
                    <p className="text-sm font-medium text-white truncate mt-0.5">
                        {alert.displayName} wants to join
                    </p>
                    {waitingCount > 1 && (
                        <p className="text-xs text-slate-400 mt-0.5">
                            +{waitingCount - 1} more waiting
                        </p>
                    )}
                </div>
                <button
                    type="button"
                    onClick={onDismiss}
                    aria-label="Dismiss alert"
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                >
                    <X className="w-4 h-4" />
                </button>
            </div>
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={onAdmit}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                >
                    Admit
                </button>
                <button
                    type="button"
                    onClick={onView}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white transition cursor-pointer"
                >
                    View
                </button>
            </div>
        </div>
    );
}

// Task 18.2 — Grouped raised-hand notice for host & co-hosts, shown at the top of the notice stack.
export function HandAlert({ names, onView, onDismiss }) {
    return (
        <div
            role="status"
            className="pointer-events-auto flex items-center gap-2.5 max-w-full pl-3 pr-1.5 py-1.5 rounded-full bg-[#282a2c] border border-[#444746] text-sm text-[#e3e3e3] shadow-lg"
        >
            <RaisedHandBadge />
            <span className="truncate">
                {names.length === 1 ? `${names[0]} raised their hand` : `${names.length} hands raised`}
            </span>
            <button
                type="button"
                onClick={onView}
                className="shrink-0 px-3 py-1 rounded-full text-sm font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer"
            >
                View
            </button>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss raised hand notice"
                className="shrink-0 p-1.5 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
            >
                <X className="w-4 h-4" />
            </button>
        </div>
    );
}

// Task 20.2 — A poll is waiting for this person's vote.
export function PollAlert({ question, isEnded, onOpen, onDismiss }) {
    return (
        <div
            role="status"
            className="pointer-events-auto flex items-center gap-2.5 max-w-full sm:max-w-md pl-4 pr-1.5 py-1.5 rounded-full bg-[#282a2c] border border-[#444746] text-sm text-[#e3e3e3] shadow-lg"
        >
            <ChartColumn className="w-4 h-4 shrink-0 text-[#a8c7fa]" />
            <span className="truncate">{isEnded ? "Poll ended" : "New poll"}: {question}</span>
            <button
                type="button"
                onClick={onOpen}
                className="shrink-0 px-3 py-1 rounded-full text-sm font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer"
            >
                {isEnded ? "View results" : "Vote"}
            </button>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss poll notice"
                className="shrink-0 p-1.5 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
            >
                <X className="w-4 h-4" />
            </button>
        </div>
    );
}

// A host or co-host has the whiteboard open. It never opens by itself for the others.
export function WhiteboardAlert({ name, onOpen, onDismiss }) {
    return (
        <div
            role="status"
            className="pointer-events-auto flex items-center gap-2.5 max-w-full sm:max-w-md pl-4 pr-1.5 py-1.5 rounded-full bg-[#282a2c] border border-[#444746] text-sm text-[#e3e3e3] shadow-lg"
        >
            <Brush className="w-4 h-4 shrink-0 text-[#a8c7fa]" />
            <span className="min-w-0 flex">
                <span className="truncate">{name}</span>
                <span className="shrink-0 whitespace-pre"> opened the whiteboard</span>
            </span>
            <button
                type="button"
                onClick={onOpen}
                className="shrink-0 px-3 py-1 rounded-full text-sm font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer"
            >
                Open
            </button>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss whiteboard notice"
                className="shrink-0 p-1.5 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
            >
                <X className="w-4 h-4" />
            </button>
        </div>
    );
}

export function NoticeStack({ notices, children = null }) {
    if (notices.length === 0 && !children) return null;
    return (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[70] w-max max-w-[calc(100vw-2rem)] flex flex-col items-center gap-2 pointer-events-none">
            {children}
            {notices.map((notice) => (
                <div
                    key={notice.id}
                    role="status"
                    className="px-4 py-2 rounded-full bg-slate-800/95 border border-slate-700 text-sm text-white shadow-lg"
                >
                    {notice.text}
                </div>
            ))}
        </div>
    );
}

// Task 9.9 — Host chooses between leaving (optionally picking a new host) and ending for all.
export function HostLeaveDialog({ eligibleNewHosts, selectedNewHostId, onSelectNewHost, busy, onEndForAll, onLeave, onClose }) {
    return (
        <div role="dialog" aria-modal="true" aria-labelledby="host-leave-title" className={OVERLAY_CLASS}>
            <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 id="host-leave-title" className="text-lg font-semibold text-white">
                            Leave or end meeting?
                        </h3>
                        <p className="text-sm text-slate-400 mt-1">
                            End the meeting for everyone, or leave and let someone else host.
                        </p>
                    </div>
                    <CloseButton onClick={onClose} />
                </div>

                {eligibleNewHosts.length > 0 && (
                    <div className="space-y-1.5">
                        <label htmlFor="new-host-select" className="block text-xs font-medium text-slate-300">
                            Assign a new host before leaving (optional)
                        </label>
                        <select
                            id="new-host-select"
                            value={selectedNewHostId}
                            onChange={(e) => onSelectNewHost(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        >
                            <option value="">Assign automatically</option>
                            {eligibleNewHosts.map(([id, name]) => (
                                <option key={id} value={id}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div className="flex flex-col gap-2 pt-1">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onEndForAll}
                        className="w-full px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
                    >
                        End meeting for all
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onLeave}
                        className="w-full px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
                    >
                        Leave meeting
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onClose}
                        className="w-full px-4 py-2 rounded-lg text-sm font-medium text-slate-400 hover:text-white transition cursor-pointer"
                    >
                        Cancel
                    </button>
                </div>
            </div>
        </div>
    );
}

// Tasks 9.2 / 9.3 — The participant chooses; mic and camera are never forced on.
export function ConsentDialog({ titleId, title, message, declineLabel, acceptLabel, onDecline, onAccept }) {
    return (
        <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={OVERLAY_CLASS}>
            <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                <div>
                    <h3 id={titleId} className="text-lg font-semibold text-white">
                        {title}
                    </h3>
                    <p className="text-sm text-slate-300 mt-1">
                        {message}
                    </p>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                        type="button"
                        onClick={onDecline}
                        className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white transition cursor-pointer"
                    >
                        {declineLabel}
                    </button>
                    <button
                        type="button"
                        onClick={onAccept}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white transition cursor-pointer"
                    >
                        {acceptLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}

// Task 16.1 — Shown when OS or browser blocks screen-sharing permission.
export function ScreenShareBlockedDialog({ onClose }) {
    return (
        <div role="dialog" aria-modal="true" aria-labelledby="screen-share-blocked-title" className={OVERLAY_CLASS}>
            <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 id="screen-share-blocked-title" className="text-lg font-semibold text-white">
                            Screen sharing permission was blocked
                        </h3>
                        <p className="text-sm text-slate-400 mt-1">
                            Allow screen sharing in your browser or system settings, then try again.
                        </p>
                    </div>
                    <CloseButton onClick={onClose} />
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5">
                    <li>Click the lock or site-settings icon at the left of the address bar and allow screen sharing.</li>
                    <li>On macOS or Windows, ensure your browser is allowed in System Settings &rarr; Privacy &rarr; Screen Recording.</li>
                    <li>Reload the page if your system asks you to restart the browser, then click Share screen again.</li>
                </ol>
                <div className="flex justify-end pt-1">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white transition cursor-pointer"
                    >
                        Got it
                    </button>
                </div>
            </div>
        </div>
    );
}

// Task 9.1 — Mute everyone except host & co-hosts.
export function MuteAllDialog({ preventUnmute, onPreventUnmuteChange, onConfirm, onClose }) {
    return (
        <div role="dialog" aria-modal="true" aria-labelledby="mute-all-title" className={OVERLAY_CLASS}>
            <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 id="mute-all-title" className="text-lg font-semibold text-white">
                            Mute all participants?
                        </h3>
                        <p className="text-sm text-slate-400 mt-1">
                            Everyone except the host and co-hosts will be muted, including screen-share audio.
                        </p>
                    </div>
                    <CloseButton onClick={onClose} />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-800/70 border border-slate-700/80 cursor-pointer">
                    <input
                        type="checkbox"
                        checked={preventUnmute}
                        onChange={(e) => onPreventUnmuteChange(e.target.checked)}
                        className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-slate-200">
                        Prevent participants from unmuting themselves
                    </span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white transition cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-sm font-semibold text-white transition cursor-pointer"
                    >
                        Mute all
                    </button>
                </div>
            </div>
        </div>
    );
}
