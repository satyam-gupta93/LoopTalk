import React, { useState } from "react";
import { Video, VideoOff, Mic, MicOff, MonitorUp, MoreVertical, X } from "lucide-react";
import RoleBadge from "../RoleBadge";
import { formatWaitDuration, initialsOf } from "../../utils/meetingFormat";

const Avatar = ({ src, name, sizeClass }) =>
    src ? (
        <img
            src={src}
            alt={name}
            className={`${sizeClass} rounded-full object-cover border border-slate-700 shrink-0`}
        />
    ) : (
        <div className={`${sizeClass} rounded-full bg-slate-700 border border-slate-600 flex items-center justify-center text-xs font-semibold text-white shrink-0`}>
            {initialsOf(name)}
        </div>
    );

const MenuItem = ({ onClick, tone = "default", children }) => (
    <button
        type="button"
        role="menuitem"
        onClick={onClick}
        className={`w-full text-left px-3 py-2 text-xs font-medium hover:bg-slate-800 transition cursor-pointer ${
            tone === "danger" ? "text-red-400" : tone === "accent" ? "text-emerald-400" : "text-slate-100"
        }`}
    >
        {children}
    </button>
);

function WaitingGroup({ entries, waitingNow, onAdmit, onAdmitAll, onDeny }) {
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Waiting ({entries.length})
                </p>
                <button
                    type="button"
                    onClick={onAdmitAll}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                >
                    Admit all
                </button>
            </div>
            {entries.map((entry) => (
                <div
                    key={entry.socketId}
                    className="p-3 rounded-xl bg-slate-800/80 border border-amber-500/30 space-y-2.5"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={entry.avatar} name={entry.displayName} sizeClass="w-9 h-9" />
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                                <span className="text-sm font-medium text-white truncate">
                                    {entry.displayName}
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                                        entry.isGuest
                                            ? "bg-slate-700/80 text-slate-200 border-slate-600"
                                            : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                    }`}
                                >
                                    {entry.isGuest ? "Guest" : "Registered"}
                                </span>
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5">
                                Waiting {formatWaitDuration(entry.joinedAt, waitingNow)}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => onAdmit(entry.socketId)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                        >
                            Admit
                        </button>
                        <button
                            type="button"
                            onClick={() => onDeny(entry.socketId)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-red-600 text-xs font-semibold text-white transition cursor-pointer"
                        >
                            Deny
                        </button>
                    </div>
                </div>
            ))}
        </div>
    );
}

// Task 12.3 / 12.4 / 12.5 — Grouped, searchable participant list with per-person host actions.
export default function ParticipantPanel({
    participants,
    participantRoles,
    guestFlags,
    participantAvatars,
    participantMediaStatus,
    self,
    isHost,
    isCoHost,
    isPrivileged,
    waitingList,
    waitingNow,
    search,
    onSearchChange,
    onClose,
    onOpenMuteAll,
    onAdmitWaiting,
    onAdmitAllWaiting,
    onDenyWaiting,
    actions,
}) {
    const [openActionMenuId, setOpenActionMenuId] = useState(null);

    const searchQuery = search.trim().toLowerCase();
    const matchesSearch = (name) => !searchQuery || String(name || "").toLowerCase().includes(searchQuery);

    const filteredWaiting = waitingList.filter((w) => matchesSearch(w.displayName));

    const allEntries = Object.entries(participants)
        .map(([id, name]) => ({
            id,
            name,
            role: id === self.id ? self.role : participantRoles[id],
        }))
        .filter((e) => matchesSearch(e.name));
    const hostEntries = allEntries
        .filter((e) => e.role === "host" || e.role === "cohost")
        .sort((a, b) => (a.role === "host" ? -1 : b.role === "host" ? 1 : 0));
    const memberEntries = allEntries.filter((e) => e.role !== "host" && e.role !== "cohost");

    const runAction = (action, id, ...args) => {
        setOpenActionMenuId(null);
        action(id, ...args);
    };

    const renderEntry = ({ id, name, role }) => {
        const isSelf = id === self.id;
        const entryIsGuest = isSelf ? self.isGuest : Boolean(guestFlags[id]);
        const entryAvatar = isSelf ? self.avatar : participantAvatars[id];
        const entryStatus = isSelf ? self.status : participantMediaStatus[id];
        const canManage = !isSelf && isPrivileged && !(isCoHost && role === "host");

        return (
            <div
                key={id}
                className="relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-800/70 border border-slate-800"
            >
                <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={entryAvatar} name={name} sizeClass="w-8 h-8" />
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm text-white font-medium truncate">
                            {name}
                            {isSelf && (
                                <span className="text-xs font-normal text-slate-400"> (You)</span>
                            )}
                        </span>
                        <RoleBadge role={role} isGuest={entryIsGuest} />
                    </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {entryStatus?.screenSharing && (
                        <span title="Sharing screen" className="text-emerald-400">
                            <MonitorUp className="w-3.5 h-3.5" />
                        </span>
                    )}
                    <span
                        title={entryStatus?.micOn ? "Microphone on" : "Muted"}
                        className={entryStatus?.micOn ? "text-slate-300" : "text-red-400"}
                    >
                        {entryStatus?.micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    </span>
                    <span
                        title={entryStatus?.cameraOn ? "Camera on" : "Camera off"}
                        className={entryStatus?.cameraOn ? "text-slate-300" : "text-slate-500"}
                    >
                        {entryStatus?.cameraOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                    </span>
                    {canManage && (
                        <div className="relative shrink-0">
                            <button
                                type="button"
                                aria-label={`Actions for ${name}`}
                                onClick={() => setOpenActionMenuId((cur) => (cur === id ? null : id))}
                                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700 transition cursor-pointer"
                            >
                                <MoreVertical className="w-4 h-4" />
                            </button>
                            {openActionMenuId === id && (
                                <div
                                    role="menu"
                                    className="absolute right-0 top-full mt-1 w-48 py-1.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl z-50"
                                >
                                    <MenuItem onClick={() => runAction(actions.onMute, id)}>Mute</MenuItem>
                                    <MenuItem onClick={() => runAction(actions.onAskToUnmute, id)}>Ask to unmute</MenuItem>
                                    <MenuItem onClick={() => runAction(actions.onStopVideo, id)}>Stop video</MenuItem>
                                    <MenuItem onClick={() => runAction(actions.onAskToStartVideo, id)}>Ask to start video</MenuItem>
                                    <MenuItem onClick={() => runAction(actions.onRename, id)}>Rename</MenuItem>
                                    {isHost && role !== "host" && (
                                        <>
                                            <div className="my-1 border-t border-slate-800" />
                                            <MenuItem onClick={() => runAction(actions.onToggleCoHost, id, role !== "cohost")}>
                                                {role === "cohost" ? "Remove co-host" : "Make co-host"}
                                            </MenuItem>
                                            {!entryIsGuest && (
                                                <MenuItem tone="accent" onClick={() => runAction(actions.onTransferHost, id)}>
                                                    Make host
                                                </MenuItem>
                                            )}
                                        </>
                                    )}
                                    {role !== "host" && (
                                        <>
                                            <div className="my-1 border-t border-slate-800" />
                                            <MenuItem tone="danger" onClick={() => runAction(actions.onRemove, id)}>Remove</MenuItem>
                                            <MenuItem tone="danger" onClick={() => runAction(actions.onBan, id)}>Ban</MenuItem>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="fixed right-4 top-4 bottom-24 w-96 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col z-50">
            <div className="flex items-center justify-between gap-2 p-4 border-b border-slate-800">
                <h2 className="text-lg font-semibold text-white">
                    Participants ({Math.max(1, Object.keys(participants).length)})
                </h2>
                <div className="flex items-center gap-2">
                    {isPrivileged && (
                        <button
                            type="button"
                            onClick={onOpenMuteAll}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white transition cursor-pointer"
                        >
                            Mute all
                        </button>
                    )}
                    <button
                        onClick={onClose}
                        className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>
            </div>
            <div className="px-4 pt-3 pb-2 border-b border-slate-800/80">
                <div className="relative">
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search participants..."
                        aria-label="Search participants"
                        className="w-full px-3 py-2 pr-8 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    {search && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => onSearchChange("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                {isPrivileged && filteredWaiting.length > 0 && (
                    <WaitingGroup
                        entries={filteredWaiting}
                        waitingNow={waitingNow}
                        onAdmit={onAdmitWaiting}
                        onAdmitAll={onAdmitAllWaiting}
                        onDeny={onDenyWaiting}
                    />
                )}

                {searchQuery && hostEntries.length === 0 && memberEntries.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                        No participants match &ldquo;{search.trim()}&rdquo;.
                    </p>
                ) : (
                    <>
                        {hostEntries.length > 0 && (
                            <div className="space-y-2">
                                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                    Hosts ({hostEntries.length})
                                </p>
                                {hostEntries.map(renderEntry)}
                            </div>
                        )}
                        <div className="space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                Participants ({memberEntries.length})
                            </p>
                            {memberEntries.length > 0 ? (
                                memberEntries.map(renderEntry)
                            ) : (
                                <p className="text-xs text-slate-500 px-1">
                                    No other participants yet.
                                </p>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
