import React, { useEffect, useRef, useState } from "react";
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
    Lock,
    LayoutGrid,
    Maximize2,
    Minimize2,
    EyeOff,
    FlipHorizontal2,
    Hand,
    MoreVertical,
    PictureInPicture2,
    Smile,
    Grid3x3,
    X,
} from "lucide-react";
import { ReactionPicker } from "./Reactions";

const REACTIONS_OFF_TEXT = "The host has disabled reactions.";
const ICON_CLASS = "w-5 h-5";
const ROUND_BUTTON_CLASS =
    "h-10 w-10 sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition cursor-pointer shrink-0";

const sideButtonClass = (active) =>
    active ? "bg-[#a8c7fa]/20 text-[#a8c7fa]" : "text-[#e3e3e3] hover:bg-[#333537]";

const LAYOUT_OPTIONS = [
    { id: "auto", label: "Auto (dynamic)", hint: "Grid, stage when sharing" },
    { id: "grid", label: "Tiled (grid)", hint: "Equal tiles" },
    { id: "speaker", label: "Speaker", hint: "Stage + bottom strip" },
    { id: "sidebar", label: "Sidebar", hint: "Stage + side column" },
];

function LayoutPreview({ id }) {
    if (id === "auto") {
        return (
            <div className="w-14 h-9 p-1 rounded-md border border-white/15 grid grid-cols-4 gap-0.5 bg-white/5">
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
            </div>
        );
    }
    if (id === "grid") {
        return (
            <div className="w-14 h-9 p-1 rounded-md border border-white/15 grid grid-cols-3 grid-rows-2 gap-0.5 bg-white/5">
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
                <span className="rounded-[2px] bg-white/25" />
            </div>
        );
    }
    if (id === "speaker") {
        return (
            <div className="w-14 h-9 p-1 rounded-md border border-white/15 flex flex-col gap-0.5 bg-white/5">
                <span className="flex-1 rounded-[2px] bg-white/25" />
                <div className="h-2 grid grid-cols-4 gap-0.5">
                    <span className="rounded-[1px] bg-white/20" />
                    <span className="rounded-[1px] bg-white/20" />
                    <span className="rounded-[1px] bg-white/20" />
                    <span className="rounded-[1px] bg-white/20" />
                </div>
            </div>
        );
    }
    return (
        <div className="w-14 h-9 p-1 rounded-md border border-white/15 flex gap-0.5 bg-white/5">
            <span className="flex-1 rounded-[2px] bg-white/25" />
            <div className="w-2.5 flex flex-col gap-0.5">
                <span className="flex-1 rounded-[1px] bg-white/20" />
                <span className="flex-1 rounded-[1px] bg-white/20" />
                <span className="flex-1 rounded-[1px] bg-white/20" />
            </div>
        </div>
    );
}

const TILES_PER_PAGE_OPTIONS = [4, 9, 16, 25];

function ToggleRow({ icon, label, checked, onToggle }) {
    return (
        <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={checked}
            onClick={onToggle}
            className="w-full flex items-center gap-2.5 py-2 text-left text-sm text-[#e3e3e3] hover:text-white transition cursor-pointer"
        >
            <span className="text-slate-400 shrink-0">{icon}</span>
            <span className="flex-1 min-w-0 truncate">{label}</span>
            <span
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
                    checked ? "bg-[#a8c7fa]" : "bg-[#444746]"
                }`}
            >
                <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full shadow transition-all ${
                        checked ? "left-4 bg-[#062e6f]" : "left-0.5 bg-white"
                    }`}
                />
            </span>
        </button>
    );
}

const toggleButtonClass = (active) =>
    active
        ? "bg-[#a8c7fa] hover:bg-[#8ab4f8] text-[#062e6f]"
        : "bg-[#333537] hover:bg-[#444746] text-[#e3e3e3]";

const deviceButtonClass = (on) =>
    on
        ? "bg-[#333537] hover:bg-[#444746] text-[#e3e3e3]"
        : "bg-[#ea4335] hover:bg-[#d93025] text-white";

// Task 20.2 — Dot shown until this person has voted on the active poll, or while the host has the whiteboard open.
const ToolsBadge = ({ className = "" }) => (
    <span
        aria-hidden="true"
        className={`absolute top-0.5 right-0.5 w-3 h-3 rounded-full bg-[#a8c7fa] border-2 border-[#1f1f1f] ${className}`}
    />
);

// Bottom control bar with the host controls menu (Task 9.10).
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
    handRaised = false,
    onToggleHand,
    canReact = true,
    onReact,
    onEndCall,
    chatOpen,
    unreadCount,
    onToggleChat,
    isPrivileged,
    meetingSettings,
    hostControlsOpen = false,
    onToggleHostControls,
    meetingToolsOpen = false,
    onToggleMeetingTools,
    pollNeedsVote = false,
    whiteboardLive = false,
    onOpenSettings,
    layout = "auto",
    onChangeLayout,
    tilesPerPage = 9,
    onChangeTilesPerPage,
    hideNoVideo = false,
    onToggleHideNoVideo,
    hideReactions = false,
    onToggleHideReactions,
    hideSelfView = false,
    onToggleHideSelfView,
    mirrorSelfView = true,
    onToggleMirrorSelfView,
    onMinimizeMeeting,
    isFullscreen = false,
    onToggleFullscreen,
}) {
    const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
    const [adjustViewOpen, setAdjustViewOpen] = useState(false);
    const barRef = useRef(null);
    let toolsStatus = "";
    if (pollNeedsVote) toolsStatus = "Vote now";
    else if (whiteboardLive) toolsStatus = "Whiteboard live";

    useEffect(() => {
        if (!layoutMenuOpen) return;
        const onPointerDown = (e) => {
            if (barRef.current && !barRef.current.contains(e.target)) {
                setLayoutMenuOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") {
                setLayoutMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [layoutMenuOpen]);

    const [reactionsOpen, setReactionsOpen] = useState(false);
    const reactionsRef = useRef(null);
    useEffect(() => {
        if (!reactionsOpen) return;
        const onPointerDown = (e) => {
            if (!reactionsRef.current?.contains(e.target)) setReactionsOpen(false);
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") setReactionsOpen(false);
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [reactionsOpen]);

    return (
        <div ref={barRef} className="relative z-30 shrink-0 flex items-center justify-center lg:justify-between gap-2 px-2 sm:px-5 py-2.5 sm:py-3 bg-[#131314]">
            <div className="hidden lg:block flex-1" />
            <div className="flex items-center gap-1 sm:gap-2.5 px-2 py-1.5 sm:px-3 sm:py-2 rounded-full bg-[#1f1f1f] border border-white/5 shadow-xl min-w-0">
                <button
                    onClick={onToggleAudio}
                    aria-label={micOn ? "Mute" : "Unmute"}
                    title={!micOn && !canUnmute ? "The host has disabled unmuting" : micOn ? "Turn off microphone" : "Turn on microphone"}
                    className={`${ROUND_BUTTON_CLASS} ${deviceButtonClass(micOn)} ${!micOn && !canUnmute ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                    {micOn ? <Mic className={ICON_CLASS} /> : <MicOff className={ICON_CLASS} />}
                </button>

                <button
                    onClick={onToggleVideo}
                    aria-label={cameraOn ? "Turn off camera" : "Turn on camera"}
                    title={cameraOn ? "Turn off camera" : "Turn on camera"}
                    className={`${ROUND_BUTTON_CLASS} ${deviceButtonClass(cameraOn)}`}
                >
                    {cameraOn ? <Video className={ICON_CLASS} /> : <VideoOff className={ICON_CLASS} />}
                </button>

                {screenAvailable && (
                    <button
                        onClick={onToggleScreen}
                        aria-label={screenSharing ? "Stop sharing" : "Share screen"}
                        title={
                            !screenSharing && !canShareScreen
                                ? "The host has disabled screen sharing."
                                : screenSharing
                                    ? "Stop sharing"
                                    : "Share screen"
                        }
                        className={`${ROUND_BUTTON_CLASS} ${toggleButtonClass(screenSharing)} ${!screenSharing && !canShareScreen ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                        {screenSharing ? <MonitorX className={ICON_CLASS} /> : <MonitorUp className={ICON_CLASS} />}
                    </button>
                )}

                {/* Task 19.1 — Phones have no room for another button, so there the reactions sit in the ⋮ menu. */}
                {onReact && (
                    <div ref={reactionsRef} className="relative hidden sm:block">
                        <button
                            type="button"
                            onClick={() => {
                                setLayoutMenuOpen(false);
                                setReactionsOpen((prev) => canReact && !prev);
                            }}
                            aria-label="Send a reaction"
                            aria-expanded={reactionsOpen && canReact}
                            // Not the native `disabled`, which would hide the tooltip in some browsers.
                            aria-disabled={!canReact}
                            title={canReact ? "Send a reaction" : REACTIONS_OFF_TEXT}
                            className={`${ROUND_BUTTON_CLASS} ${toggleButtonClass(reactionsOpen && canReact)} ${canReact ? "" : "opacity-50 cursor-not-allowed"}`}
                        >
                            <Smile className={ICON_CLASS} />
                        </button>
                        {reactionsOpen && canReact && (
                            <ReactionPicker
                                onPick={onReact}
                                className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-50"
                            />
                        )}
                    </div>
                )}

                {onToggleHand && (
                    <button
                        type="button"
                        onClick={onToggleHand}
                        aria-label={handRaised ? "Lower hand" : "Raise hand"}
                        aria-pressed={handRaised}
                        title={handRaised ? "Lower hand (Alt+Y)" : "Raise hand (Alt+Y)"}
                        className={`${ROUND_BUTTON_CLASS} ${toggleButtonClass(handRaised)}`}
                    >
                        <Hand className={ICON_CLASS} />
                    </button>
                )}

                {onChangeLayout && (
                    <div className="relative">
                        <button
                            onClick={() => setLayoutMenuOpen((prev) => !prev)}
                            title="More options"
                            aria-label="More options"
                            aria-haspopup="menu"
                            aria-expanded={layoutMenuOpen}
                            className={`relative ${ROUND_BUTTON_CLASS} w-9 sm:w-10 ${toggleButtonClass(layoutMenuOpen)}`}
                        >
                            <MoreVertical className={ICON_CLASS} />
                            {toolsStatus && <ToolsBadge className="md:hidden" />}
                        </button>
                        {layoutMenuOpen && (
                            <div
                                role="menu"
                                className="absolute bottom-full right-1/2 translate-x-1/2 mb-3 w-64 max-w-[calc(100vw-1rem)] py-1.5 px-1.5 rounded-xl bg-[#1f1f1f] border border-[#333537] shadow-2xl z-50 text-left"
                            >
                                {onReact && !canReact && (
                                    <p className="sm:hidden px-3 pt-1 pb-2.5 mb-1.5 border-b border-[#333537] text-xs text-[#9aa0a6]">
                                        {REACTIONS_OFF_TEXT}
                                    </p>
                                )}
                                {onReact && canReact && (
                                    <ReactionPicker
                                        onPick={(reaction) => {
                                            setLayoutMenuOpen(false);
                                            onReact(reaction);
                                        }}
                                        className="sm:hidden pb-1.5 mb-1.5 border-b border-[#333537]"
                                    />
                                )}
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        setLayoutMenuOpen(false);
                                        setAdjustViewOpen(true);
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                >
                                    <LayoutGrid className="w-4 h-4 text-[#c4c7c5] shrink-0" />
                                    Adjust view
                                </button>
                                {/* Narrow screens have no room for the Meeting tools button, so it sits here. */}
                                {onToggleMeetingTools && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setLayoutMenuOpen(false);
                                            onToggleMeetingTools();
                                        }}
                                        className="md:hidden w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                    >
                                        <Grid3x3 className="w-4 h-4 text-[#c4c7c5] shrink-0" />
                                        Meeting tools
                                        {toolsStatus && <span className="ml-auto text-xs font-medium text-[#a8c7fa]">{toolsStatus}</span>}
                                    </button>
                                )}
                                {onToggleFullscreen && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setLayoutMenuOpen(false);
                                            onToggleFullscreen();
                                        }}
                                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                    >
                                        {isFullscreen
                                            ? <Minimize2 className="w-4 h-4 text-[#c4c7c5] shrink-0" />
                                            : <Maximize2 className="w-4 h-4 text-[#c4c7c5] shrink-0" />}
                                        {isFullscreen ? "Exit full screen" : "Full screen"}
                                    </button>
                                )}
                                {onMinimizeMeeting && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setLayoutMenuOpen(false);
                                            onMinimizeMeeting();
                                        }}
                                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                    >
                                        <PictureInPicture2 className="w-4 h-4 text-[#c4c7c5] shrink-0" />
                                        Minimize meeting
                                    </button>
                                )}
                                {onOpenSettings && (
                                    <>
                                        <div className="my-1.5 border-t border-[#333537]" />
                                        <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setLayoutMenuOpen(false);
                                                onOpenSettings();
                                            }}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                        >
                                            <Settings className="w-4 h-4 text-[#c4c7c5] shrink-0" />
                                            Settings
                                        </button>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                )}

                <button
                    onClick={onEndCall}
                    aria-label="Leave call"
                    title="Leave call"
                    className="h-10 sm:h-12 px-4 sm:px-6 rounded-full bg-[#ea4335] hover:bg-[#d93025] text-white flex items-center justify-center transition cursor-pointer shrink-0"
                >
                    <PhoneOff className={ICON_CLASS} />
                </button>
            </div>

            <div className="flex items-center lg:flex-1 lg:justify-end">
                <div className="flex items-center gap-0.5 sm:gap-1 px-1.5 py-1.5 sm:px-2 sm:py-2 rounded-full bg-[#1f1f1f] border border-white/5 shadow-xl">
                <button
                    onClick={onToggleChat}
                    aria-label="Chat with everyone"
                    title="Chat with everyone"
                    className={`relative ${ROUND_BUTTON_CLASS} ${sideButtonClass(chatOpen)}`}
                >
                    <MessageSquare className={ICON_CLASS} />
                    {!chatOpen && unreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-5 h-5 px-1 bg-emerald-600 rounded-full flex items-center justify-center text-[11px] font-bold text-white">
                            {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                    )}
                </button>

                {onToggleMeetingTools && (
                    <button
                        type="button"
                        onClick={() => {
                            setLayoutMenuOpen(false);
                            onToggleMeetingTools();
                        }}
                        title="Meeting tools"
                        aria-label={toolsStatus ? `Meeting tools, ${toolsStatus.toLowerCase()}` : "Meeting tools"}
                        aria-pressed={meetingToolsOpen}
                        // ROUND_BUTTON_CLASS sets `flex`, so narrow screens need the stronger max-md rule.
                        className={`relative ${ROUND_BUTTON_CLASS} max-md:hidden ${sideButtonClass(meetingToolsOpen)}`}
                    >
                        <Grid3x3 className={ICON_CLASS} />
                        {toolsStatus && <ToolsBadge />}
                    </button>
                )}

                {isPrivileged && (
                    <button
                        type="button"
                        onClick={() => {
                            setLayoutMenuOpen(false);
                            onToggleHostControls?.();
                        }}
                        title="Host controls"
                        aria-label="Host controls"
                        aria-pressed={hostControlsOpen}
                        className={`relative ${ROUND_BUTTON_CLASS} ${sideButtonClass(hostControlsOpen)}`}
                    >
                        <Lock className={ICON_CLASS} />
                        {meetingSettings.isLocked && (
                            <span
                                aria-label="Meeting locked"
                                className="absolute bottom-1 right-1 w-2.5 h-2.5 bg-amber-400 rounded-full border-2 border-[#1f1f1f]"
                            />
                        )}
                    </button>
                )}
                </div>
            </div>

            {adjustViewOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
                    onClick={() => setAdjustViewOpen(false)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Adjust view"
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-sm rounded-2xl bg-[#1f1f1f] border border-[#333537] shadow-2xl p-5 text-left space-y-4"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h2 className="text-lg font-semibold text-white">Adjust view</h2>
                                <p className="text-xs text-[#9aa0a6] mt-0.5">Selection is saved for future meetings</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setAdjustViewOpen(false)}
                                aria-label="Close"
                                className="p-1.5 rounded-full text-[#c4c7c5] hover:bg-[#333537] hover:text-white transition cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="space-y-1.5" role="radiogroup" aria-label="Layout">
                            {LAYOUT_OPTIONS.map(({ id, label, hint }) => {
                                const active = layout === id;
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        title={hint}
                                        onClick={() => onChangeLayout?.(id)}
                                        className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl transition cursor-pointer ${
                                            active ? "bg-[#333537]/80" : "hover:bg-[#333537]/40"
                                        }`}
                                    >
                                        <span className="flex items-center gap-3 min-w-0">
                                            <span
                                                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                                    active ? "border-[#a8c7fa]" : "border-[#8e918f]"
                                                }`}
                                            >
                                                {active && <span className="w-2.5 h-2.5 rounded-full bg-[#a8c7fa]" />}
                                            </span>
                                            <span className="text-sm font-medium text-[#e3e3e3] truncate">{label}</span>
                                        </span>
                                        <LayoutPreview id={id} />
                                    </button>
                                );
                            })}
                        </div>

                        {onChangeTilesPerPage && (
                            <div className="pt-3 border-t border-[#333537] space-y-2">
                                <div>
                                    <p className="text-sm font-medium text-white">Tiles</p>
                                    <p className="text-xs text-[#9aa0a6]">
                                        Maximum tiles to display, depending on window size.
                                    </p>
                                </div>
                                <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#131314]">
                                    {TILES_PER_PAGE_OPTIONS.map((count) => (
                                        <button
                                            key={count}
                                            type="button"
                                            aria-pressed={tilesPerPage === count}
                                            onClick={() => onChangeTilesPerPage(count)}
                                            className={`py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                                tilesPerPage === count
                                                    ? "bg-[#a8c7fa] text-[#062e6f]"
                                                    : "text-[#c4c7c5] hover:text-white hover:bg-[#282a2c]"
                                            }`}
                                        >
                                            {count}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {(onToggleHideNoVideo || onToggleHideReactions || onToggleHideSelfView || onToggleMirrorSelfView) && (
                            <div className="pt-2 border-t border-[#333537] space-y-0.5">
                                {onToggleHideNoVideo && (
                                    <ToggleRow
                                        icon={<VideoOff className="w-4 h-4" />}
                                        label="Hide tiles without video"
                                        checked={hideNoVideo}
                                        onToggle={onToggleHideNoVideo}
                                    />
                                )}
                                {onToggleHideReactions && (
                                    <ToggleRow
                                        icon={<Smile className="w-4 h-4" />}
                                        label="Hide reactions"
                                        checked={hideReactions}
                                        onToggle={onToggleHideReactions}
                                    />
                                )}
                                {onToggleHideSelfView && (
                                    <ToggleRow
                                        icon={<EyeOff className="w-4 h-4" />}
                                        label="Hide self view"
                                        checked={hideSelfView}
                                        onToggle={onToggleHideSelfView}
                                    />
                                )}
                                {onToggleMirrorSelfView && (
                                    <ToggleRow
                                        icon={<FlipHorizontal2 className="w-4 h-4" />}
                                        label="Mirror my video"
                                        checked={mirrorSelfView}
                                        onToggle={onToggleMirrorSelfView}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
