import React, { useState } from "react";
import {
    Video,
    VideoOff,
    Mic,
    MicOff,
    PhoneOff,
    MonitorUp,
    MonitorX,
    MessageSquare,
    Settings,
    Users,
    Lock,
    Unlock,
    ShieldCheck,
} from "lucide-react";

const PARTICIPANT_PERMISSION_TOGGLES = [
    { key: "allowChat", label: "Send chat messages" },
    { key: "allowScreenShare", label: "Share their screen" },
    { key: "allowSelfUnmute", label: "Unmute themselves" },
    { key: "allowSelfRename", label: "Rename themselves" },
];

const toggleButtonClass = (active) =>
    active
        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
        : "bg-slate-800 hover:bg-slate-700 text-white";

const deviceButtonClass = (on) =>
    on
        ? "bg-slate-800 hover:bg-slate-700 text-white"
        : "bg-red-600 hover:bg-red-700 text-white";

// Bottom control bar with the host tools menu (Task 9.10).
export default function ControlBar({
    micOn,
    cameraOn,
    screenSharing,
    screenAvailable,
    canUnmute,
    canShareScreen,
    onToggleVideo,
    onToggleAudio,
    onToggleScreen,
    onEndCall,
    participantCount,
    waitingCount,
    participantsOpen,
    onToggleParticipants,
    chatOpen,
    unreadCount,
    onToggleChat,
    isPrivileged,
    meetingSettings,
    savingSettingKey,
    onToggleSetting,
    onCopyInvite,
    onOpenMuteAll,
    onOpenSettings,
}) {
    const [hostToolsOpen, setHostToolsOpen] = useState(false);

    return (
        <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2">
            <div className="flex items-center gap-3 px-6 py-3 bg-slate-900/95 backdrop-blur-sm border border-slate-800 rounded-2xl shadow-2xl">
                <button
                    onClick={onToggleVideo}
                    className={`p-4 rounded-xl transition ${deviceButtonClass(cameraOn)}`}
                >
                    {cameraOn ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
                </button>

                <button
                    onClick={onToggleAudio}
                    title={!micOn && !canUnmute ? "The host has disabled unmuting" : undefined}
                    className={`p-4 rounded-xl transition ${deviceButtonClass(micOn)} ${!micOn && !canUnmute ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                    {micOn ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6" />}
                </button>

                <button
                    onClick={onEndCall}
                    className="p-4 rounded-xl bg-red-600 hover:bg-red-700 text-white transition"
                >
                    <PhoneOff className="w-6 h-6" />
                </button>

                {screenAvailable && (
                    <button
                        onClick={onToggleScreen}
                        title={!screenSharing && !canShareScreen ? "The host has disabled screen sharing" : undefined}
                        className={`p-4 rounded-xl transition ${toggleButtonClass(screenSharing)} ${!screenSharing && !canShareScreen ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                        {screenSharing ? <MonitorUp className="w-6 h-6" /> : <MonitorX className="w-6 h-6" />}
                    </button>
                )}

                <button
                    onClick={onToggleParticipants}
                    aria-label="Participants"
                    className={`relative p-4 rounded-xl transition ${toggleButtonClass(participantsOpen)}`}
                >
                    <Users className="w-6 h-6" />
                    <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 bg-slate-700 border border-slate-600 rounded-full flex items-center justify-center text-[11px] font-semibold">
                        {participantCount}
                    </span>
                    {isPrivileged && waitingCount > 0 && (
                        <span
                            aria-label={`${waitingCount} waiting`}
                            className="absolute -top-1 -left-1 min-w-5 h-5 px-1 bg-amber-500 text-slate-950 rounded-full flex items-center justify-center text-[11px] font-bold shadow"
                        >
                            +{waitingCount}
                        </span>
                    )}
                </button>

                <button
                    onClick={onToggleChat}
                    className="relative p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition"
                >
                    <MessageSquare className="w-6 h-6" />
                    {!chatOpen && unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-6 h-6 bg-emerald-600 rounded-full flex items-center justify-center text-xs font-bold">
                            {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                    )}
                </button>

                {isPrivileged && (
                    <div className="relative">
                        <button
                            onClick={() => setHostToolsOpen((prev) => !prev)}
                            title="Host tools"
                            aria-label="Host tools"
                            aria-haspopup="menu"
                            aria-expanded={hostToolsOpen}
                            className={`relative p-4 rounded-xl transition ${toggleButtonClass(hostToolsOpen)}`}
                        >
                            <ShieldCheck className="w-6 h-6" />
                            {meetingSettings.isLocked && (
                                <span className="absolute -top-1 -right-1 w-5 h-5 bg-amber-500 rounded-full flex items-center justify-center">
                                    <Lock className="w-3 h-3 text-slate-950" />
                                </span>
                            )}
                        </button>
                        {hostToolsOpen && (
                            <div
                                role="menu"
                                className="absolute bottom-full right-0 mb-3 w-72 py-2 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl z-50"
                            >
                                <p className="px-4 pt-1 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                                    Host tools
                                </p>
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        setHostToolsOpen(false);
                                        onCopyInvite();
                                    }}
                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-emerald-400 hover:bg-slate-800 transition cursor-pointer"
                                >
                                    Copy invite
                                </button>
                                <button
                                    type="button"
                                    role="menuitem"
                                    disabled={Boolean(savingSettingKey)}
                                    onClick={() => onToggleSetting("isLocked")}
                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-100 hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                                >
                                    {meetingSettings.isLocked
                                        ? <Unlock className="w-4 h-4 text-amber-400" />
                                        : <Lock className="w-4 h-4 text-slate-300" />}
                                    {meetingSettings.isLocked ? "Unlock meeting" : "Lock meeting"}
                                </button>
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        setHostToolsOpen(false);
                                        onOpenMuteAll();
                                    }}
                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                >
                                    <MicOff className="w-4 h-4 text-slate-300" />
                                    Mute all
                                </button>
                                <div className="my-2 border-t border-slate-800" />
                                <p className="px-4 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                                    Let participants
                                </p>
                                {PARTICIPANT_PERMISSION_TOGGLES.map(({ key, label }) => {
                                    const enabled = meetingSettings[key] !== false;
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            role="menuitemcheckbox"
                                            aria-checked={enabled}
                                            disabled={Boolean(savingSettingKey)}
                                            onClick={() => onToggleSetting(key)}
                                            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-slate-100 hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                                        >
                                            <span>{label}</span>
                                            <span
                                                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
                                                    enabled ? "bg-emerald-600" : "bg-slate-700"
                                                }`}
                                            >
                                                <span
                                                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${
                                                        enabled ? "left-4" : "left-0.5"
                                                    }`}
                                                />
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {isPrivileged && (
                    <button
                        onClick={onOpenSettings}
                        aria-label="Meeting settings"
                        className="p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition"
                    >
                        <Settings className="w-6 h-6" />
                    </button>
                )}
            </div>
        </div>
    );
}
