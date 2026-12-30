import React, { useEffect, useState } from "react";
import { Mic, Settings, Video, Volume2, X } from "lucide-react";

const TABS = [
    { id: "audio", label: "Audio", icon: <Volume2 className="w-4 h-4 shrink-0" /> },
    { id: "video", label: "Video", icon: <Video className="w-4 h-4 shrink-0" /> },
];

const GENERAL_SETTING_TOGGLES = [
    { key: "isLocked", label: "Lock meeting", hint: "Prevent new participants from joining." },
    { key: "waitingRoom", label: "Waiting room", hint: "Hold new participants until the host admits them." },
    { key: "allowGuests", label: "Allow guests", hint: "Let people without an account join." },
    { key: "muteOnEntry", label: "Mute on entry", hint: "Automatically mute new participants when they join." },
    { key: "cameraOffOnEntry", label: "Camera off on entry", hint: "New participants join with their camera off." },
    { key: "allowChat", label: "Send chat messages", hint: "Let participants post in-call messages." },
    { key: "allowReactions", label: "Send reactions", hint: "Let participants send emoji reactions." },
    { key: "allowQuestions", label: "Ask questions", hint: "Let participants ask questions in Q&A." },
    { key: "notesEdit", label: "Edit notes", hint: "Let participants edit the shared notes." },
    { key: "whiteboardEdit", label: "Draw on the whiteboard", hint: "Let participants draw on the shared whiteboard." },
    { key: "allowScreenShare", label: "Share their screen", hint: "Let participants present their screen." },
    { key: "allowSelfUnmute", label: "Unmute themselves", hint: "Let muted participants turn their microphone back on." },
    { key: "allowSelfRename", label: "Rename themselves", hint: "Let participants change their display name." },
];

// Google Meet style centred Settings modal with left sidebar (Audio, Video, and Host General settings).
export default function InCallSettingsModal({
    isOpen,
    onClose,
    isPrivileged = false,
    meetingSettings,
    savingSettingKey,
    onToggleSetting,
    passwordControls = null,
    mirrorSelfView = true,
    onToggleMirrorSelfView,
    devices,
}) {
    const [activeTab, setActiveTab] = useState("audio");

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e) => {
            if (e.key === "Escape") onClose?.();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const {
        cameras = [],
        microphones = [],
        speakers = [],
        selectedCameraId = "",
        selectedMicId = "",
        selectedSpeakerId = "",
        onSelectCamera,
        onSelectMic,
        onSelectSpeaker,
        speakerSelectionSupported = false,
        testingSpeaker = false,
        onTestSpeaker,
    } = devices || {};

    const tabs = isPrivileged
        ? [...TABS, { id: "meeting", label: "General", icon: <Settings className="w-4 h-4 shrink-0" /> }]
        : TABS;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Settings"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-2xl h-[460px] max-h-[85vh] rounded-2xl bg-[#1f1f1f] border border-[#333537] shadow-2xl flex flex-col sm:flex-row overflow-hidden text-left"
            >
                <div className="sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-[#333537] p-4 flex flex-col">
                    <div className="flex items-center justify-between mb-4 px-2">
                        <h2 className="text-lg font-medium text-[#e3e3e3]">Settings</h2>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close settings"
                            className="sm:hidden p-1.5 rounded-full text-[#c4c7c5] hover:bg-[#333537] hover:text-white transition cursor-pointer"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                    <nav className="flex sm:flex-col gap-1 overflow-x-auto sm:overflow-visible">
                        {tabs.map((tab) => {
                            const active = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`flex items-center gap-3 px-4 py-2.5 rounded-full text-sm font-medium transition cursor-pointer whitespace-nowrap ${
                                        active
                                            ? "bg-[#3c4a63]/70 text-[#a8c7fa]"
                                            : "text-[#e3e3e3] hover:bg-[#282a2c]"
                                    }`}
                                >
                                    {tab.icon}
                                    {tab.label}
                                </button>
                            );
                        })}
                    </nav>
                </div>

                <div className="flex-1 min-w-0 flex flex-col">
                    <div className="hidden sm:flex items-center justify-end p-3">
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close settings"
                            className="p-2 rounded-full text-[#c4c7c5] hover:bg-[#333537] hover:text-white transition cursor-pointer"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    <div className="flex-1 overflow-y-auto px-6 pb-6 pt-4 sm:pt-0 space-y-6">
                        {activeTab === "audio" && (
                            <>
                                <div className="space-y-2">
                                    <label htmlFor="incall-mic-select" className="block text-xs font-medium text-[#a8c7fa]">
                                        Microphone
                                    </label>
                                    <div className="relative flex items-center">
                                        <Mic className="w-4 h-4 text-[#9aa0a6] absolute left-3.5 pointer-events-none" />
                                        <select
                                            id="incall-mic-select"
                                            value={selectedMicId}
                                            onChange={(e) => onSelectMic?.(e.target.value)}
                                            disabled={microphones.length === 0}
                                            className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#282a2c] border border-[#444746] text-sm text-[#e3e3e3] focus:outline-none focus:border-[#a8c7fa] disabled:opacity-50"
                                        >
                                            {microphones.length === 0 ? (
                                                <option value="">No microphone found</option>
                                            ) : (
                                                microphones.map((mic, i) => (
                                                    <option key={mic.deviceId || i} value={mic.deviceId}>
                                                        {mic.label || `Microphone ${i + 1}`}
                                                    </option>
                                                ))
                                            )}
                                        </select>
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <label htmlFor="incall-speaker-select" className="block text-xs font-medium text-[#a8c7fa]">
                                        Speaker
                                    </label>
                                    <div className="flex items-center gap-3">
                                        <div className="relative flex-1 flex items-center">
                                            <Volume2 className="w-4 h-4 text-[#9aa0a6] absolute left-3.5 pointer-events-none" />
                                            <select
                                                id="incall-speaker-select"
                                                value={selectedSpeakerId}
                                                onChange={(e) => onSelectSpeaker?.(e.target.value)}
                                                disabled={!speakerSelectionSupported || speakers.length === 0}
                                                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#282a2c] border border-[#444746] text-sm text-[#e3e3e3] focus:outline-none focus:border-[#a8c7fa] disabled:opacity-50"
                                            >
                                                {!speakerSelectionSupported ? (
                                                    <option value="">System default speaker</option>
                                                ) : speakers.length === 0 ? (
                                                    <option value="">No speaker found</option>
                                                ) : (
                                                    speakers.map((sp, i) => (
                                                        <option key={sp.deviceId || i} value={sp.deviceId}>
                                                            {sp.label || `Speaker ${i + 1}`}
                                                        </option>
                                                    ))
                                                )}
                                            </select>
                                        </div>
                                        {onTestSpeaker && (
                                            <button
                                                type="button"
                                                onClick={onTestSpeaker}
                                                disabled={testingSpeaker}
                                                className="px-4 py-2.5 rounded-lg text-sm font-medium text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer disabled:opacity-50 shrink-0"
                                            >
                                                {testingSpeaker ? "Playing..." : "Test"}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </>
                        )}

                        {activeTab === "video" && (
                            <>
                                <div className="space-y-2">
                                    <label htmlFor="incall-camera-select" className="block text-xs font-medium text-[#a8c7fa]">
                                        Camera
                                    </label>
                                    <div className="relative flex items-center">
                                        <Video className="w-4 h-4 text-[#9aa0a6] absolute left-3.5 pointer-events-none" />
                                        <select
                                            id="incall-camera-select"
                                            value={selectedCameraId}
                                            onChange={(e) => onSelectCamera?.(e.target.value)}
                                            disabled={cameras.length === 0}
                                            className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#282a2c] border border-[#444746] text-sm text-[#e3e3e3] focus:outline-none focus:border-[#a8c7fa] disabled:opacity-50"
                                        >
                                            {cameras.length === 0 ? (
                                                <option value="">No camera found</option>
                                            ) : (
                                                cameras.map((cam, i) => (
                                                    <option key={cam.deviceId || i} value={cam.deviceId}>
                                                        {cam.label || `Camera ${i + 1}`}
                                                    </option>
                                                ))
                                            )}
                                        </select>
                                    </div>
                                </div>

                                {onToggleMirrorSelfView && (
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={mirrorSelfView}
                                        onClick={onToggleMirrorSelfView}
                                        className="w-full flex items-center justify-between gap-4 py-2 text-left cursor-pointer"
                                    >
                                        <div>
                                            <p className="text-sm font-medium text-[#e3e3e3]">Mirror my video</p>
                                            <p className="text-xs text-[#9aa0a6] mt-0.5">
                                                Flip your self-view horizontally. Others always see you normally.
                                            </p>
                                        </div>
                                        <span
                                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
                                                mirrorSelfView ? "bg-[#a8c7fa]" : "bg-[#444746]"
                                            }`}
                                        >
                                            <span
                                                className={`absolute top-0.5 h-4 w-4 rounded-full transition ${
                                                    mirrorSelfView ? "left-4 bg-[#062e6f]" : "left-0.5 bg-white"
                                                }`}
                                            />
                                        </span>
                                    </button>
                                )}
                            </>
                        )}

                        {activeTab === "meeting" && isPrivileged && (
                            <div className="space-y-4">
                                <div>
                                    <p className="text-sm font-medium text-[#e3e3e3]">Meeting settings</p>
                                    <p className="text-xs text-[#9aa0a6] mt-0.5">
                                        Changes apply immediately to everyone in the call.
                                    </p>
                                </div>
                                <div className="space-y-3">
                                    {GENERAL_SETTING_TOGGLES.map(({ key, label, hint }) => {
                                        const isBooleanDefaultFalse =
                                            key === "isLocked" ||
                                            key === "waitingRoom" ||
                                            key === "muteOnEntry" ||
                                            key === "cameraOffOnEntry";
                                        const enabled = isBooleanDefaultFalse
                                            ? Boolean(meetingSettings?.[key])
                                            : meetingSettings?.[key] !== false;
                                        return (
                                            <button
                                                key={key}
                                                type="button"
                                                role="switch"
                                                aria-checked={enabled}
                                                disabled={Boolean(savingSettingKey)}
                                                onClick={() => onToggleSetting?.(key)}
                                                className="w-full flex items-start justify-between gap-4 py-1 text-left transition cursor-pointer disabled:opacity-50"
                                            >
                                                <div className="min-w-0">
                                                    <p className="text-sm font-medium text-[#e3e3e3]">{label}</p>
                                                    <p className="text-xs text-[#9aa0a6] mt-0.5">{hint}</p>
                                                </div>
                                                <span
                                                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition mt-0.5 ${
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
                                {passwordControls && (
                                    <div className="pt-4 border-t border-[#333537]">{passwordControls}</div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
