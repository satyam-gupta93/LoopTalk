import React, { useEffect, useRef, useState } from "react";
import { Maximize2, MicOff, Minimize2, MonitorOff, MonitorUp, MoreVertical, Pin, PinOff, Sparkles, Volume2, ZoomIn, ZoomOut } from "lucide-react";
import RaisedHandBadge from "./RaisedHandBadge";
import { TileReactions } from "./Reactions";
import { initialsOf, tileTintOf } from "../../utils/meetingFormat";

const MENU_ITEM_CLASS =
    "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[13px] font-medium whitespace-nowrap transition cursor-pointer";

// A remote participant's tile: camera video (or picture/initials when off), or a separate screen-share tile (Task 16.2 / 16.7).
export default function VideoTile({
    video,
    name,
    avatar,
    status,
    isScreenShare = false,
    isSpeaking = false,
    handRaised = false,
    reactions = null,
    isPinned = false,
    onTogglePin,
    isSpotlight = false,
    onExitSpotlight,
    canSpotlight = false,
    onSpotlight,
    onRemoveSpotlight,
    canStopShare = false,
    onStopScreenShare,
    compact,
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [viewMode, setViewMode] = useState("fit"); // "fit" | "actual"
    const [isFullscreen, setIsFullscreen] = useState(false);
    const tileRef = useRef(null);
    const menuRef = useRef(null);

    useEffect(() => {
        if (!menuOpen) return;
        const onPointerDown = (e) => {
            if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") setMenuOpen(false);
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [menuOpen]);

    useEffect(() => {
        if (!isScreenShare) return;
        const onFullscreenChange = () => {
            setIsFullscreen(document.fullscreenElement === tileRef.current);
        };
        document.addEventListener("fullscreenchange", onFullscreenChange);
        return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
    }, [isScreenShare]);

    const handleToggleFullscreen = async () => {
        try {
            if (document.fullscreenElement === tileRef.current) {
                await document.exitFullscreen();
            } else if (tileRef.current?.requestFullscreen) {
                await tileRef.current.requestFullscreen();
            }
        } catch {
            // ignore fullscreen errors (e.g. browser restriction)
        }
    };
    const hasLiveVideo = Boolean(
        video.stream?.getVideoTracks?.().some((t) => t.readyState === "live" && t.enabled)
    );
    const screenHasAudio = isScreenShare && Boolean(
        video.stream?.getAudioTracks?.().some((t) => t.readyState === "live" && t.enabled)
    );
    const showVideo = isScreenShare
        ? true
        : status
            ? Boolean(status.cameraOn)
            : hasLiveVideo;
    const isMuted = !isScreenShare && status ? !status.micOn : false;
    const displayName = name || "Unknown";
    const tint = tileTintOf(video.socketId || displayName);

    return (
        <div
            ref={tileRef}
            className={`group relative min-h-0 rounded-2xl overflow-hidden bg-[#1f1f1f] border shadow-xl transition-shadow ${
                isSpeaking
                    ? "border-[#a8c7fa] ring-2 ring-[#a8c7fa]/80 shadow-[#a8c7fa]/20"
                    : "border-white/5"
            } ${compact ? "aspect-video" : "h-full w-full"}`}
        >
            <div className={isScreenShare && viewMode === "actual" ? "w-full h-full overflow-auto bg-black" : "w-full h-full"}>
                <video
                    data-socket={video.socketId}
                    ref={(ref) => {
                        if (ref && video.stream && ref.srcObject !== video.stream) {
                            ref.srcObject = video.stream;
                        }
                    }}
                    autoPlay
                    playsInline
                    className={
                        isScreenShare
                            ? viewMode === "actual"
                                ? "max-w-none w-auto h-auto block"
                                : "w-full h-full object-contain bg-black"
                            : `w-full h-full object-cover ${showVideo ? "" : "opacity-0"}`
                    }
                />
            </div>
            {!showVideo && (
                <div
                    className="absolute inset-0 flex items-center justify-center"
                    style={{ background: tint.bg }}
                >
                    {avatar ? (
                        <img
                            src={avatar}
                            alt={displayName}
                            className="w-20 h-20 rounded-full object-cover shadow-lg"
                        />
                    ) : (
                        <div
                            className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-medium text-white shadow-lg"
                            style={{ backgroundColor: tint.avatar }}
                        >
                            {initialsOf(displayName)}
                        </div>
                    )}
                </div>
            )}
            <div className="absolute top-3 right-3 flex flex-wrap items-center justify-end gap-1.5 z-20">
                {isMuted && (
                    <div
                        aria-label="Muted"
                        title="Muted"
                        className="w-7 h-7 rounded-full bg-black/35 backdrop-blur-xs flex items-center justify-center text-white/90"
                    >
                        <MicOff className="w-3.5 h-3.5" />
                    </div>
                )}
                {isSpotlight && (
                    <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/95 text-white text-[11px] font-semibold">
                        <Sparkles className="w-3 h-3" />
                        Spotlight
                    </div>
                )}
                {isSpotlight && onExitSpotlight && (
                    <button
                        type="button"
                        onClick={onExitSpotlight}
                        className="px-2.5 py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium transition cursor-pointer"
                    >
                        Exit spotlight view
                    </button>
                )}
                {isPinned && !isSpotlight && (
                    <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/90 text-slate-950 text-[11px] font-semibold">
                        <Pin className="w-3 h-3" />
                        Pinned
                    </div>
                )}
                {isScreenShare && (
                    <>
                        {screenHasAudio && (
                            <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/90 border border-emerald-500/40 text-emerald-200 text-[11px] font-medium">
                                <Volume2 className="w-3.5 h-3.5" />
                                Audio shared
                            </div>
                        )}
                        <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600/90 text-white text-[11px] font-medium">
                            <MonitorUp className="w-3.5 h-3.5" />
                            Sharing
                        </div>
                        <button
                            type="button"
                            onClick={() => setViewMode((m) => (m === "fit" ? "actual" : "fit"))}
                            title={viewMode === "fit" ? "Switch to actual size" : "Fit to stage"}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium transition cursor-pointer"
                        >
                            {viewMode === "fit" ? (
                                <>
                                    <ZoomIn className="w-3.5 h-3.5" />
                                    Actual size
                                </>
                            ) : (
                                <>
                                    <ZoomOut className="w-3.5 h-3.5" />
                                    Fit
                                </>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={handleToggleFullscreen}
                            aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                            title={isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium transition cursor-pointer"
                        >
                            {isFullscreen ? (
                                <>
                                    <Minimize2 className="w-3.5 h-3.5" />
                                    Exit
                                </>
                            ) : (
                                <>
                                    <Maximize2 className="w-3.5 h-3.5" />
                                    Fullscreen
                                </>
                            )}
                        </button>
                    </>
                )}
            </div>
            {(onTogglePin || canSpotlight || (isScreenShare && canStopShare)) && (
                <div
                    className={`absolute inset-0 flex items-center justify-center pointer-events-none z-20 transition-opacity duration-150 ${
                        menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                    }`}
                >
                    <div ref={menuRef} className="relative pointer-events-auto flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-black/55 backdrop-blur-sm shadow-lg">
                        {onTogglePin && (
                            <button
                                type="button"
                                aria-label={isPinned ? `Unpin ${displayName}` : `Pin ${displayName}`}
                                title={isPinned ? "Unpin" : "Pin to screen"}
                                onClick={() => {
                                    setMenuOpen(false);
                                    onTogglePin();
                                }}
                                className={`p-2 rounded-full transition cursor-pointer ${
                                    isPinned
                                        ? "bg-[#a8c7fa]/25 text-[#a8c7fa]"
                                        : "text-white hover:bg-white/15"
                                }`}
                            >
                                {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                            </button>
                        )}
                        {(canSpotlight || (isScreenShare && canStopShare)) && (
                            <button
                                type="button"
                                aria-label={`More options for ${displayName}`}
                                title="More options"
                                onClick={() => setMenuOpen((prev) => !prev)}
                                className="p-2 rounded-full text-white hover:bg-white/15 transition cursor-pointer"
                            >
                                <MoreVertical className="w-4 h-4" />
                            </button>
                        )}
                        {menuOpen && (
                            <div
                                role="menu"
                                className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-max min-w-44 p-1 rounded-xl bg-[#1f1f1f] border border-[#333537] shadow-2xl z-30"
                            >
                                {canSpotlight && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setMenuOpen(false);
                                            if (isSpotlight) {
                                                onRemoveSpotlight?.();
                                            } else {
                                                onSpotlight?.(video.socketId);
                                            }
                                        }}
                                        className={MENU_ITEM_CLASS + " text-[#e3e3e3] hover:bg-[#333537]"}
                                    >
                                        <Sparkles className="w-3.5 h-3.5 text-[#c4c7c5] shrink-0" />
                                        {isSpotlight ? "Remove spotlight" : "Spotlight for everyone"}
                                    </button>
                                )}
                                {isScreenShare && canStopShare && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setMenuOpen(false);
                                            onStopScreenShare?.(video.socketId);
                                        }}
                                        className={MENU_ITEM_CLASS + " text-red-300 hover:bg-red-500/15"}
                                    >
                                        <MonitorOff className="w-3.5 h-3.5 shrink-0" />
                                        Stop screen share
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
            <TileReactions reactions={reactions} />
            <div className="absolute bottom-3 left-3.5 flex items-center gap-1.5 max-w-[85%] z-10">
                {handRaised && <RaisedHandBadge />}
                <span className="text-sm text-white font-medium truncate drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                    {isScreenShare ? `${displayName} is presenting` : displayName}
                </span>
            </div>
        </div>
    );
}
