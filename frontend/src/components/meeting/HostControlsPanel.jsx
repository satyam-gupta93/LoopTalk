import React from "react";
import { Copy, Lock, MicOff, Unlock, X } from "lucide-react";

const CONTRIBUTOR_TOGGLES = [
    {
        key: "allowScreenShare",
        label: "Share their screen",
        hint: "Let participants present their screen or a tab.",
    },
    {
        key: "allowChat",
        label: "Send chat messages",
        hint: "Let participants post in-call messages.",
    },
    {
        key: "allowReactions",
        label: "Send reactions",
        hint: "Let participants send emoji reactions.",
    },
    {
        key: "allowQuestions",
        label: "Ask questions",
        hint: "Let participants ask questions in Q&A.",
    },
    {
        key: "notesEdit",
        label: "Edit notes",
        hint: "Turning this off lets only hosts edit the shared notes.",
    },
    {
        key: "whiteboardEdit",
        label: "Draw on the whiteboard",
        hint: "Turning this off lets participants only view the whiteboard.",
    },
    {
        key: "allowSelfUnmute",
        label: "Turn on their microphone",
        hint: "Turning this off keeps muted participants from unmuting themselves.",
    },
    {
        key: "allowSelfRename",
        label: "Rename themselves",
        hint: "Let participants change their display name.",
    },
];

function Switch({ checked }) {
    return (
        <span
            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
                checked ? "bg-[#a8c7fa]" : "bg-[#444746]"
            }`}
        >
            <span
                className={`absolute top-0.5 h-4 w-4 rounded-full transition ${
                    checked ? "left-4 bg-[#062e6f]" : "left-0.5 bg-white"
                }`}
            />
        </span>
    );
}

// Meet-style right side panel for host moderation controls.
export default function HostControlsPanel({
    meetingSettings,
    savingSettingKey,
    onToggleSetting,
    onCopyInvite,
    onOpenMuteAll,
    onClose,
}) {
    const isLocked = Boolean(meetingSettings?.isLocked);

    return (
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <h2 className="text-lg font-medium text-[#e3e3e3]">Host controls</h2>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close host controls"
                    className="p-2 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5 space-y-5">
                <p className="text-xs leading-relaxed text-[#9aa0a6]">
                    Use these host settings to keep control of your meeting. Only hosts have access to these controls.
                </p>

                <div className="space-y-3">
                    <p className="text-sm font-medium text-white">Meeting moderation</p>

                    <div className="rounded-2xl bg-[#282a2c] p-4 space-y-4">
                        <button
                            type="button"
                            role="switch"
                            aria-checked={isLocked}
                            disabled={Boolean(savingSettingKey)}
                            onClick={() => onToggleSetting?.("isLocked")}
                            className="w-full flex items-start justify-between gap-3 text-left transition cursor-pointer disabled:opacity-50"
                        >
                            <div className="min-w-0">
                                <span className="flex items-center gap-2 text-sm font-medium text-[#e3e3e3]">
                                    {isLocked
                                        ? <Unlock className="w-4 h-4 text-amber-400 shrink-0" />
                                        : <Lock className="w-4 h-4 text-[#c4c7c5] shrink-0" />}
                                    Lock meeting
                                </span>
                                <p className="text-xs text-[#9aa0a6] mt-1">
                                    Prevent new people from joining this meeting.
                                </p>
                            </div>
                            <Switch checked={isLocked} />
                        </button>

                        <div className="border-t border-white/10 pt-3 flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => onOpenMuteAll?.()}
                                className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-[#333537] hover:bg-[#444746] text-xs font-medium text-[#e3e3e3] transition cursor-pointer"
                            >
                                <MicOff className="w-3.5 h-3.5" />
                                Mute all
                            </button>
                            <button
                                type="button"
                                onClick={() => onCopyInvite?.()}
                                className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-[#333537] hover:bg-[#444746] text-xs font-medium text-[#a8c7fa] transition cursor-pointer"
                            >
                                <Copy className="w-3.5 h-3.5" />
                                Copy invite
                            </button>
                        </div>

                        <div className="border-t border-white/10 pt-4 space-y-4">
                            <p className="text-xs font-medium text-[#9aa0a6]">Let contributors</p>
                            {CONTRIBUTOR_TOGGLES.map(({ key, label, hint }) => {
                                const enabled = meetingSettings?.[key] !== false;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        role="switch"
                                        aria-checked={enabled}
                                        disabled={Boolean(savingSettingKey)}
                                        onClick={() => onToggleSetting?.(key)}
                                        className="w-full flex items-start justify-between gap-3 text-left transition cursor-pointer disabled:opacity-50"
                                    >
                                        <div className="min-w-0">
                                            <span className="block text-sm font-medium text-[#e3e3e3]">{label}</span>
                                            <span className="block text-xs text-[#9aa0a6] mt-0.5 leading-snug">{hint}</span>
                                        </div>
                                        <Switch checked={enabled} />
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
