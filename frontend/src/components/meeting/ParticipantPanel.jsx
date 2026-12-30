import React, { useState } from "react";
import { ChevronDown, Hand, Lock, Mic, MicOff, MoreVertical, Search, Unlock, UserPlus, X } from "lucide-react";
import RaisedHandBadge from "./RaisedHandBadge";
import { formatWaitDuration, initialsOf, tileTintOf } from "../../utils/meetingFormat";

const Avatar = ({ src, name, sizeClass }) =>
    src ? (
        <img
            src={src}
            alt={name}
            className={`${sizeClass} rounded-full object-cover border border-white/10 shrink-0`}
        />
    ) : (
        <div
            className={`${sizeClass} rounded-full flex items-center justify-center text-sm font-medium text-white shrink-0`}
            style={{ backgroundColor: tileTintOf(name).avatar }}
        >
            {initialsOf(name)}
        </div>
    );

const MenuItem = ({ onClick, tone = "default", children }) => (
    <button
        type="button"
        role="menuitem"
        onClick={onClick}
        className={`w-full text-left px-3 py-2 text-xs font-medium hover:bg-[#333537] transition cursor-pointer ${
            tone === "danger" ? "text-red-400" : tone === "accent" ? "text-[#a8c7fa]" : "text-[#e3e3e3]"
        }`}
    >
        {children}
    </button>
);

const PARTICIPANT_PERMISSION_TOGGLES = [
    { key: "allowChat", label: "Send chat messages" },
    { key: "allowReactions", label: "Send reactions" },
    { key: "allowQuestions", label: "Ask questions" },
    { key: "notesEdit", label: "Edit notes" },
    { key: "whiteboardEdit", label: "Draw on the whiteboard" },
    { key: "allowScreenShare", label: "Share their screen" },
    { key: "allowSelfUnmute", label: "Unmute themselves" },
    { key: "allowSelfRename", label: "Rename themselves" },
];

function WaitingGroup({ entries, waitingNow, onAdmit, onAdmitAll, onDeny }) {
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
                <p className="text-sm font-medium text-[#e3e3e3]">
                    Waiting ({entries.length})
                </p>
                <button
                    type="button"
                    onClick={onAdmitAll}
                    className="px-3 py-1.5 rounded-full bg-[#a8c7fa] hover:bg-[#8ab4f8] text-xs font-semibold text-[#062e6f] transition cursor-pointer"
                >
                    Admit all
                </button>
            </div>
            {entries.map((entry) => (
                <div
                    key={entry.socketId}
                    className="p-3 rounded-xl bg-[#282a2c] border border-amber-500/30 space-y-2.5"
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
                                            ? "bg-[#444746] text-[#e3e3e3] border-transparent"
                                            : "bg-[#a8c7fa]/15 text-[#a8c7fa] border-transparent"
                                    }`}
                                >
                                    {entry.isGuest ? "Guest" : "Registered"}
                                </span>
                            </div>
                            <p className="text-xs text-[#9aa0a6] mt-0.5">
                                Waiting {formatWaitDuration(entry.joinedAt, waitingNow)}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => onAdmit(entry.socketId)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#a8c7fa] hover:bg-[#8ab4f8] text-xs font-semibold text-[#062e6f] transition cursor-pointer"
                        >
                            Admit
                        </button>
                        <button
                            type="button"
                            onClick={() => onDeny(entry.socketId)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#444746] hover:bg-[#ea4335] text-xs font-semibold text-white transition cursor-pointer"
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
    spotlightSocketId = null,
    raisedHandIds = null,
    handQueue = [],
    onOpenMuteAll,
    onCopyInvite,
    meetingSettings,
    savingSettingKey,
    onToggleSetting,
    onAdmitWaiting,
    onAdmitAllWaiting,
    onDenyWaiting,
    actions,
}) {
    // Keyed by list as well as person, since someone with a raised hand appears in two lists.
    const [openActionMenuId, setOpenActionMenuId] = useState(null);
    const [hostControlsOpen, setHostControlsOpen] = useState(false);
    const [contributorsOpen, setContributorsOpen] = useState(true);
    const meetingLocked = Boolean(meetingSettings?.isLocked);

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
    // Meet shows one "Contributors" list with the host first, not separate Hosts/Participants groups.
    const sortedEntries = [...hostEntries, ...memberEntries];

    // Task 18.2 — Server order is the queue order. Number before searching so positions never shift.
    const handEntries = handQueue
        .map(({ socketId }, index) => ({
            id: socketId,
            name: participants[socketId] || "Participant",
            role: socketId === self.id ? self.role : participantRoles[socketId],
            queueNumber: index + 1,
        }))
        .filter((e) => matchesSearch(e.name));

    const runAction = (action, id, ...args) => {
        setOpenActionMenuId(null);
        action(id, ...args);
    };

    const renderEntry = ({ id, name, role, queueNumber = null }) => {
        const isSelf = id === self.id;
        const menuKey = queueNumber ? `hand:${id}` : id;
        const entryIsGuest = isSelf ? self.isGuest : Boolean(guestFlags[id]);
        const entryAvatar = isSelf ? self.avatar : participantAvatars[id];
        const entryStatus = isSelf ? self.status : participantMediaStatus[id];
        const canManage = !isSelf && isPrivileged && !(isCoHost && role === "host");

        return (
            <div
                key={id}
                className="relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg hover:bg-white/5 transition"
            >
                <div className="flex items-center gap-3 min-w-0">
                    {queueNumber && (
                        <span
                            aria-label={`Number ${queueNumber} in the queue`}
                            className="min-w-6 h-6 px-1.5 shrink-0 rounded-full bg-[#fdd663] text-[#202124] flex items-center justify-center text-xs font-semibold tabular-nums"
                        >
                            {queueNumber}
                        </span>
                    )}
                    <Avatar src={entryAvatar} name={name} sizeClass="w-10 h-10" />
                    <div className="min-w-0">
                        <span className="block text-sm text-[#e3e3e3] font-medium truncate">
                            {name}
                            {isSelf ? " (You)" : ""}
                        </span>
                        {(role === "host" || role === "cohost") && (
                            <span className="block text-xs text-[#9aa0a6] truncate">
                                {role === "host" ? "Meeting host" : "Co-host"}
                            </span>
                        )}
                    </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {queueNumber && (
                        <button
                            type="button"
                            onClick={() => runAction(actions.onLowerHand, id)}
                            aria-label={isSelf ? "Lower your hand" : `Lower ${name}'s hand`}
                            title="Lower hand"
                            className="px-2.5 py-1 rounded-full text-xs font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer"
                        >
                            Lower
                        </button>
                    )}
                    {!queueNumber && raisedHandIds?.has(id) && <RaisedHandBadge />}
                    <span
                        title={entryStatus?.micOn ? "Microphone on" : "Muted"}
                        className="text-[#c4c7c5] flex items-center"
                    >
                        {entryStatus?.micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    </span>
                    {canManage && (
                        <div className="relative shrink-0">
                            <button
                                type="button"
                                aria-label={`Actions for ${name}`}
                                onClick={() => setOpenActionMenuId((cur) => (cur === menuKey ? null : menuKey))}
                                className="p-1.5 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
                            >
                                <MoreVertical className="w-4 h-4" />
                            </button>
                            {openActionMenuId === menuKey && (
                                <div
                                    role="menu"
                                    className="absolute right-0 top-full mt-1 w-48 py-1.5 rounded-xl bg-[#1f1f1f] border border-[#333537] shadow-2xl z-50"
                                >
                                    {raisedHandIds?.has(id) && (
                                        <MenuItem onClick={() => runAction(actions.onLowerHand, id)}>Lower hand</MenuItem>
                                    )}
                                    <MenuItem onClick={() => runAction(actions.onMute, id)}>Mute</MenuItem>
                                    <MenuItem onClick={() => runAction(actions.onAskToUnmute, id)}>Ask to unmute</MenuItem>
                                    <MenuItem onClick={() => runAction(actions.onStopVideo, id)}>Stop video</MenuItem>
                                    {entryStatus?.screenSharing && (
                                        <MenuItem tone="danger" onClick={() => runAction(actions.onStopScreenShare, id)}>
                                            Stop screen share
                                        </MenuItem>
                                    )}
                                    <MenuItem onClick={() => runAction(actions.onAskToStartVideo, id)}>Ask to start video</MenuItem>
                                    {spotlightSocketId === id ? (
                                        <MenuItem tone="accent" onClick={() => runAction(actions.onRemoveSpotlight)}>
                                            Remove spotlight
                                        </MenuItem>
                                    ) : (
                                        <MenuItem tone="accent" onClick={() => runAction(actions.onSetSpotlight, id)}>
                                            Spotlight for everyone
                                        </MenuItem>
                                    )}
                                    <MenuItem onClick={() => runAction(actions.onRename, id)}>Rename</MenuItem>
                                    {isHost && role !== "host" && (
                                        <>
                                            <div className="my-1 border-t border-[#333537]" />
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
                                            <div className="my-1 border-t border-[#333537]" />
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
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <h2 className="text-lg font-medium text-[#e3e3e3]">
                    People
                </h2>
                <div className="flex items-center gap-2">
                    <button
                        onClick={onClose}
                        aria-label="Close people panel"
                        className="p-2 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>
            </div>
            <div className="px-4 pb-3">
                <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-[#9aa0a6] absolute left-3.5 pointer-events-none" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search for people"
                        aria-label="Search for people"
                        className="w-full pl-10 pr-8 py-2.5 rounded-full bg-[#131314] border border-white/10 text-sm text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none focus:border-[#a8c7fa]/60 transition"
                    />
                    {search && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => onSearchChange("")}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9aa0a6] hover:text-white cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            </div>
            <div className="px-4 pb-3 space-y-2.5">
                {onCopyInvite && (
                    <button
                        type="button"
                        onClick={onCopyInvite}
                        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#1a73e8] hover:bg-[#185abc] text-sm font-medium text-white transition cursor-pointer"
                    >
                        <UserPlus className="w-4 h-4" />
                        Add people
                    </button>
                )}
                {isPrivileged && (
                    <>
                        <button
                            type="button"
                            onClick={() => setHostControlsOpen((prev) => !prev)}
                            aria-expanded={hostControlsOpen}
                            className="relative w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-[#444746] hover:bg-[#282a2c] text-sm font-medium text-[#e3e3e3] transition cursor-pointer"
                        >
                            <Lock className="w-4 h-4 text-[#c4c7c5]" />
                            Host controls
                            <ChevronDown
                                className={`w-4 h-4 text-[#c4c7c5] absolute right-3 transition-transform ${
                                    hostControlsOpen ? "rotate-180" : ""
                                }`}
                            />
                        </button>
                        {hostControlsOpen && (
                            <div className="rounded-xl bg-[#282a2c] p-2 space-y-0.5">
                                <button
                                    type="button"
                                    role="menuitem"
                                    disabled={Boolean(savingSettingKey)}
                                    onClick={() => onToggleSetting?.("isLocked")}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer disabled:opacity-50"
                                >
                                    {meetingLocked
                                        ? <Unlock className="w-4 h-4 text-amber-400" />
                                        : <Lock className="w-4 h-4 text-[#c4c7c5]" />}
                                    {meetingLocked ? "Unlock meeting" : "Lock meeting"}
                                </button>
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => onOpenMuteAll?.()}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                >
                                    <MicOff className="w-4 h-4 text-[#c4c7c5]" />
                                    Mute all
                                </button>
                                <div className="my-2 border-t border-white/10" />
                                <p className="px-3 pb-1 text-xs font-medium text-[#9aa0a6]">Let participants</p>
                                {PARTICIPANT_PERMISSION_TOGGLES.map(({ key, label }) => {
                                    const enabled = meetingSettings?.[key] !== false;
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            role="menuitemcheckbox"
                                            aria-checked={enabled}
                                            disabled={Boolean(savingSettingKey)}
                                            onClick={() => onToggleSetting?.(key)}
                                            className="w-full flex items-center justify-between gap-3 px-3 py-2 text-sm text-[#e3e3e3] hover:bg-[#333537] rounded-lg transition cursor-pointer disabled:opacity-50"
                                        >
                                            <span>{label}</span>
                                            <span
                                                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
                                                    enabled ? "bg-[#a8c7fa]" : "bg-[#444746]"
                                                }`}
                                            >
                                                <span
                                                    className={`absolute top-0.5 h-4 w-4 rounded-full transition ${
                                                        enabled ? "left-4 bg-[#062e6f]" : "left-0.5 bg-white"
                                                    }`}
                                                />
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </>
                )}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-4">
                {isPrivileged && handEntries.length > 0 && (
                    <section aria-label="Raised hands" className="rounded-xl bg-[#282a2c]">
                        <div className="flex items-center gap-2 px-3.5 py-3">
                            <Hand className="w-4 h-4 text-[#fdd663]" />
                            <span className="text-sm font-medium text-[#e3e3e3]">Raised hands</span>
                            <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#e3e3e3] text-[#1f1f1f] flex items-center justify-center text-[11px] font-semibold">
                                {handQueue.length}
                            </span>
                            <button
                                type="button"
                                onClick={() => actions.onLowerAllHands()}
                                className="ml-auto px-2.5 py-1 rounded-full text-xs font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer"
                            >
                                Lower all hands
                            </button>
                        </div>
                        <div className="mx-3.5 border-t border-white/10" />
                        <div className="p-1.5 space-y-0.5">{handEntries.map(renderEntry)}</div>
                    </section>
                )}

                {isPrivileged && filteredWaiting.length > 0 && (
                    <WaitingGroup
                        entries={filteredWaiting}
                        waitingNow={waitingNow}
                        onAdmit={onAdmitWaiting}
                        onAdmitAll={onAdmitAllWaiting}
                        onDeny={onDenyWaiting}
                    />
                )}

                <div className="space-y-2">
                    <p className="text-sm font-medium text-white px-1">In the meeting</p>
                    {searchQuery && sortedEntries.length === 0 ? (
                        <p className="text-xs text-[#9aa0a6] text-center py-4">
                            No people match &ldquo;{search.trim()}&rdquo;.
                        </p>
                    ) : (
                        <div className="rounded-xl bg-[#282a2c]">
                            <button
                                type="button"
                                onClick={() => setContributorsOpen((prev) => !prev)}
                                aria-expanded={contributorsOpen}
                                className="w-full flex items-center gap-2 px-3.5 py-3 cursor-pointer"
                            >
                                <ChevronDown
                                    className={`w-4 h-4 text-[#c4c7c5] transition-transform ${
                                        contributorsOpen ? "" : "-rotate-90"
                                    }`}
                                />
                                <span className="flex-1 text-left text-sm font-medium text-[#e3e3e3]">
                                    Contributors
                                </span>
                                <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#e3e3e3] text-[#1f1f1f] flex items-center justify-center text-[11px] font-semibold">
                                    {sortedEntries.length}
                                </span>
                            </button>
                            {contributorsOpen && (
                                <>
                                    <div className="mx-3.5 border-t border-white/10" />
                                    <div className="p-1.5 space-y-0.5">
                                        {sortedEntries.map(renderEntry)}
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
