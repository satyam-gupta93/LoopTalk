import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, EyeOff, FlipHorizontal2, Maximize2, MicOff, MoreVertical, Pencil, Pin, PinOff } from "lucide-react";
import RaisedHandBadge from "./RaisedHandBadge";
import { TileReactions } from "./Reactions";
import VideoTile from "./VideoTile";
import { initialsOf, tileTintOf } from "../../utils/meetingFormat";

const GRID_GAP_PX = 12;
const SELF_KEY = "__self__";
const NARROW_BREAKPOINT_PX = 768;

// Tiles stretch to fill their cell like Google Meet, but stay between portrait 3:4 and widescreen 16:9.
const MIN_TILE_ASPECT = 3 / 4;
const MAX_TILE_ASPECT = 16 / 9;

const tileForCols = (count, cols, width, height) => {
    const rows = Math.ceil(count / cols);
    const cellWidth = (width - GRID_GAP_PX * (cols - 1)) / cols;
    const cellHeight = (height - GRID_GAP_PX * (rows - 1)) / rows;
    const tileWidth = Math.max(0, Math.floor(Math.min(cellWidth, cellHeight * MAX_TILE_ASPECT)));
    const tileHeight = Math.max(0, Math.floor(Math.min(cellHeight, tileWidth / MIN_TILE_ASPECT)));
    return { cols, tileWidth, tileHeight, area: tileWidth * tileHeight };
};

// Picks the column count that gives the largest tiles for `count` tiles inside `width` x `height`.
// On narrow screens (< 768px), forces a single-column layout (Task 17.9).
const fitGrid = (count, width, height, singleColumn = false) => {
    if (count <= 0 || width <= 0 || height <= 0) return { cols: 1, tileWidth: 0, tileHeight: 0 };
    if (singleColumn) return tileForCols(count, 1, width, height);
    const candidates = [];
    for (let cols = 1; cols <= count; cols += 1) candidates.push(tileForCols(count, cols, width, height));
    const largest = Math.max(...candidates.map((c) => c.area));
    // Among arrangements with nearly the biggest tiles, prefer the fewest empty cells (4 -> no 3+1),
    // then the bigger tiles.
    const nearBest = candidates.filter((c) => c.area >= largest * 0.75);
    const emptyCells = (c) => Math.ceil(count / c.cols) * c.cols - count;
    nearBest.sort((a, b) => emptyCells(a) - emptyCells(b) || b.area - a.area);
    return nearBest[0] || candidates[0];
};

const useIsNarrow = () => {
    const [narrow, setNarrow] = useState(() =>
        typeof window !== "undefined" ? window.innerWidth < NARROW_BREAKPOINT_PX : false
    );
    useEffect(() => {
        const update = () => setNarrow(window.innerWidth < NARROW_BREAKPOINT_PX);
        window.addEventListener("resize", update);
        window.addEventListener("orientationchange", update);
        return () => {
            window.removeEventListener("resize", update);
            window.removeEventListener("orientationchange", update);
        };
    }, []);
    return narrow;
};

// Callback ref so the observer re-attaches when the grid container mounts after a layout switch.
const useElementSize = () => {
    const [el, setEl] = useState(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        if (!el || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            setSize((prev) =>
                prev.width === Math.round(width) && prev.height === Math.round(height)
                    ? prev
                    : { width: Math.round(width), height: Math.round(height) }
            );
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [el]);
    return [setEl, size];
};

// Plays a remote stream whose tile is not on screen (another grid page or hidden), so audio never drops.
function OffscreenAudio({ stream }) {
    return (
        <audio
            autoPlay
            className="hidden"
            ref={(el) => {
                if (el && el.srcObject !== stream) el.srcObject = stream;
            }}
        />
    );
}

function SelfView({ localVideoRef, self, handRaised = false, reactions = null, canRename, onRenameSelf, mirrored = true, isPinnedSelf = false, onTogglePinSelf, onHideSelfView, onToggleMirrorSelfView }) {
    const { name, avatar, micOn, cameraOn } = self;
    const tint = tileTintOf(`self:${name}`);
    const [selfMenuOpen, setSelfMenuOpen] = useState(false);
    const selfMenuRef = useRef(null);

    useEffect(() => {
        if (!selfMenuOpen) return;
        const onPointerDown = (e) => {
            if (selfMenuRef.current && !selfMenuRef.current.contains(e.target)) setSelfMenuOpen(false);
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") setSelfMenuOpen(false);
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [selfMenuOpen]);
    return (
        <div className="group relative w-full h-full rounded-2xl overflow-hidden bg-[#1f1f1f] border border-white/5 shadow-xl">
            <video
                ref={(el) => {
                    localVideoRef.current = el;
                    // The element remounts when switching layouts or grid pages, so re-attach the camera stream.
                    if (el && window.localStream && el.srcObject !== window.localStream) {
                        el.srcObject = window.localStream;
                    }
                }}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${mirrored ? "-scale-x-100" : ""} ${cameraOn ? "" : "opacity-0"}`}
            />
            {!cameraOn && (
                <div
                    className="absolute inset-0 flex items-center justify-center"
                    style={{ background: tint.bg }}
                >
                    {avatar ? (
                        <img
                            src={avatar}
                            alt={name}
                            className="w-20 h-20 rounded-full object-cover shadow-lg"
                        />
                    ) : (
                        <div
                            className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-medium text-white shadow-lg"
                            style={{ backgroundColor: tint.avatar }}
                        >
                            {initialsOf(name)}
                        </div>
                    )}
                </div>
            )}
            {!micOn && (
                <div
                    aria-label="Muted"
                    title="Muted"
                    className="absolute top-3 right-3 w-7 h-7 rounded-full bg-black/35 backdrop-blur-xs flex items-center justify-center text-white/90 z-20"
                >
                    <MicOff className="w-3.5 h-3.5" />
                </div>
            )}
            {isPinnedSelf && (
                <div className="absolute top-3 left-3 flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/90 text-slate-950 text-[11px] font-semibold z-20">
                    <Pin className="w-3 h-3" />
                    Pinned
                </div>
            )}
            {(onTogglePinSelf || onHideSelfView || onToggleMirrorSelfView) && (
                <div
                    className={`absolute inset-0 flex items-center justify-center pointer-events-none z-20 transition-opacity duration-150 ${
                        selfMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                    }`}
                >
                    <div ref={selfMenuRef} className="relative pointer-events-auto flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-black/55 backdrop-blur-sm shadow-lg">
                        {onTogglePinSelf && (
                            <button
                                type="button"
                                aria-label={isPinnedSelf ? "Unpin your video" : "Pin your video to screen"}
                                title={isPinnedSelf ? "Unpin" : "Pin to screen"}
                                onClick={() => {
                                    setSelfMenuOpen(false);
                                    onTogglePinSelf();
                                }}
                                className={`p-2 rounded-full transition cursor-pointer ${
                                    isPinnedSelf
                                        ? "bg-[#a8c7fa]/25 text-[#a8c7fa]"
                                        : "text-white hover:bg-white/15"
                                }`}
                            >
                                {isPinnedSelf ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                            </button>
                        )}
                        {(canRename || onHideSelfView || onToggleMirrorSelfView) && (
                            <button
                                type="button"
                                aria-label="More options for your video"
                                title="More options"
                                onClick={() => setSelfMenuOpen((prev) => !prev)}
                                className="p-2 rounded-full text-white hover:bg-white/15 transition cursor-pointer"
                            >
                                <MoreVertical className="w-4 h-4" />
                            </button>
                        )}
                        {selfMenuOpen && (
                            <div
                                role="menu"
                                className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-max min-w-44 p-1 rounded-xl bg-[#1f1f1f] border border-[#333537] shadow-2xl z-30 text-left"
                            >
                                {canRename && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setSelfMenuOpen(false);
                                            onRenameSelf?.();
                                        }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[13px] font-medium whitespace-nowrap text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                    >
                                        <Pencil className="w-3.5 h-3.5 text-[#c4c7c5] shrink-0" />
                                        Rename
                                    </button>
                                )}
                                {onHideSelfView && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setSelfMenuOpen(false);
                                            onHideSelfView();
                                        }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[13px] font-medium whitespace-nowrap text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                    >
                                        <EyeOff className="w-3.5 h-3.5 text-[#c4c7c5] shrink-0" />
                                        Hide self view
                                    </button>
                                )}
                                {onToggleMirrorSelfView && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setSelfMenuOpen(false);
                                            onToggleMirrorSelfView();
                                        }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[13px] font-medium whitespace-nowrap text-[#e3e3e3] hover:bg-[#333537] transition cursor-pointer"
                                    >
                                        <FlipHorizontal2 className="w-3.5 h-3.5 text-[#c4c7c5] shrink-0" />
                                        Mirror my video
                                        <span className="ml-auto text-[11px] text-[#9aa0a6]">
                                            {mirrored ? "On" : "Off"}
                                        </span>
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
            <TileReactions reactions={reactions} />
            <div className="absolute bottom-3 left-3.5 flex items-center gap-1.5 max-w-[90%] z-10">
                {handRaised && <RaisedHandBadge />}
                <span className="text-sm text-white font-medium truncate drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                    {name} (You)
                </span>
            </div>
        </div>
    );
}

// Lays out remote tiles (camera + separate screen-share tiles) and the self-view for the chosen layout.
export default function VideoStage({
    videos,
    participants,
    participantMediaStatus,
    participantAvatars,
    participantRoles,
    guestFlags,
    localVideoRef,
    self,
    canRename,
    onRenameSelf,
    isPrivileged = false,
    isHost = false,
    onStopScreenShare,
    layout = "auto",
    activeSpeakerId = null,
    speakingIds = null,
    raisedHandIds = null,
    reactions = [],
    tilesPerPage = 9,
    hideNoVideo = false,
    pinnedKey = null,
    onTogglePin,
    spotlightSocketId = null,
    spotlightDismissed = false,
    onExitSpotlight,
    onSetSpotlight,
    onRemoveSpotlight,
    hideSelfView = false,
    onShowSelfView,
    mirrorSelfView = true,
    onHideSelfView,
    onToggleMirrorSelfView,
    minimized = false,
    onRestoreMinimized,
    panelOpen = false,
}) {
    const [page, setPage] = useState(0);
    const [gridRef, gridSize] = useElementSize();
    const isNarrow = useIsNarrow();
    const touchStartXRef = useRef(null);

    const isScreenShareVideo = (video) => {
        const status = participantMediaStatus[video.socketId];
        return Boolean(
            status?.screenSharing &&
            status?.screenStreamId &&
            video.streamId === status.screenStreamId
        );
    };

    const screenShareVideo = videos.find(isScreenShareVideo) || null;
    const pinnedVideo = pinnedKey ? videos.find((v) => (v.key || v.socketId) === pinnedKey) || null : null;
    const cameraVideoOf = (socketId) =>
        socketId ? videos.find((v) => v.socketId === socketId && !isScreenShareVideo(v)) || null : null;
    const spotlightVideo = spotlightSocketId && !spotlightDismissed ? cameraVideoOf(spotlightSocketId) : null;
    const selfPinned = pinnedKey === SELF_KEY;
    const mainIsSelf = Boolean(selfPinned && !spotlightVideo && !hideSelfView);
    // Task 17.7 — Spotlight overrides a viewer's own pin and layout (unless they clicked "Exit spotlight view").
    const effectiveLayout = spotlightVideo || pinnedVideo || mainIsSelf
        ? (layout === "speaker" ? "speaker" : "sidebar")
        : layout === "auto"
            ? (screenShareVideo ? "sidebar" : "grid")
            : layout;
    // Stage priority: active spotlight > local pin (remote or self) > auto-share > active speaker > first remote camera.
    const mainVideo = mainIsSelf
        ? null
        : spotlightVideo ||
          pinnedVideo ||
          (layout === "auto" ? screenShareVideo : null) ||
          cameraVideoOf(activeSpeakerId) ||
          videos.find((v) => !isScreenShareVideo(v)) ||
          videos[0] ||
          null;
    const stripVideos = mainIsSelf ? videos : mainVideo ? videos.filter((v) => v !== mainVideo) : [];
    const isGrid = !mainIsSelf && (effectiveLayout === "grid" || !mainVideo);

    // Task 17.3 / 17.8 — Grid pages: own tile first (always page 1) unless hidden, optionally hiding camera-off participants.
    const gridItems = [
        ...(hideSelfView ? [] : [{ key: SELF_KEY, isSelf: true }]),
        ...videos
            .filter((v) => {
                if (!hideNoVideo || isScreenShareVideo(v)) return true;
                return participantMediaStatus[v.socketId]?.cameraOn !== false;
            })
            .map((v) => ({ key: v.key || v.socketId, video: v })),
    ];
    const effectiveTilesPerPage = isNarrow ? Math.min(tilesPerPage, 3) : tilesPerPage;
    const pageCount = Math.max(1, Math.ceil(gridItems.length / effectiveTilesPerPage));
    // If people leave and the current page empties, fall back to the last page that still has tiles.
    const currentPage = Math.min(page, pageCount - 1);
    const pageItems = gridItems.slice(currentPage * effectiveTilesPerPage, (currentPage + 1) * effectiveTilesPerPage);
    const { cols, tileWidth, tileHeight } = fitGrid(pageItems.length, gridSize.width, gridSize.height, isNarrow);

    const handleGridTouchStart = (e) => {
        touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
    };
    const handleGridTouchEnd = (e) => {
        if (touchStartXRef.current == null || pageCount <= 1) return;
        const endX = e.changedTouches?.[0]?.clientX;
        const deltaX = typeof endX === "number" ? endX - touchStartXRef.current : 0;
        touchStartXRef.current = null;
        if (Math.abs(deltaX) < 40) return;
        if (deltaX < 0 && currentPage < pageCount - 1) setPage(currentPage + 1);
        if (deltaX > 0 && currentPage > 0) setPage(currentPage - 1);
    };

    const renderedKeys = new Set(
        minimized
            ? (mainVideo ? [mainVideo.key || mainVideo.socketId] : [])
            : isGrid
                ? pageItems.filter((item) => item.video).map((item) => item.key)
                : videos.map((v) => v.key || v.socketId)
    );
    const offscreenVideos = videos.filter((v) => !renderedKeys.has(v.key || v.socketId));

    const renderTile = (video, { isScreenShare, compact }) => {
        const status = participantMediaStatus[video.socketId];
        const targetRole = participantRoles[video.socketId];
        const canStopShare = Boolean(
            isScreenShare && isPrivileged && (isHost || targetRole !== "host")
        );
        const isSpeaking = Boolean(!isScreenShare && speakingIds?.has(video.socketId));
        const tileKey = video.key || video.socketId;
        const isPinned = Boolean(pinnedKey && tileKey === pinnedKey);
        const isSpotlight = Boolean(!isScreenShare && spotlightSocketId && video.socketId === spotlightSocketId);
        return (
            <VideoTile
                key={tileKey}
                video={video}
                name={participants[video.socketId]}
                avatar={participantAvatars[video.socketId]}
                role={targetRole}
                isGuest={Boolean(guestFlags[video.socketId])}
                status={status}
                isScreenShare={isScreenShare}
                isSpeaking={isSpeaking}
                handRaised={Boolean(!isScreenShare && raisedHandIds?.has(video.socketId))}
                reactions={isScreenShare ? null : reactions.filter((r) => r.socketId === video.socketId)}
                isPinned={isPinned}
                onTogglePin={onTogglePin ? () => onTogglePin(video, isScreenShare) : undefined}
                isSpotlight={isSpotlight}
                onExitSpotlight={isSpotlight && !spotlightDismissed ? onExitSpotlight : undefined}
                canSpotlight={Boolean(!isScreenShare && isPrivileged)}
                onSpotlight={onSetSpotlight}
                onRemoveSpotlight={onRemoveSpotlight}
                canStopShare={canStopShare}
                onStopScreenShare={onStopScreenShare}
                compact={compact}
            />
        );
    };

    const selfViewProps = {
        localVideoRef,
        self,
        handRaised: Boolean(raisedHandIds?.has(self.id)),
        reactions: reactions.filter((r) => r.socketId === self.id),
        canRename,
        onRenameSelf,
        mirrored: mirrorSelfView,
        isPinnedSelf: pinnedKey === SELF_KEY,
        onTogglePinSelf: onTogglePin ? () => onTogglePin({ key: SELF_KEY, socketId: self.id }) : undefined,
        onHideSelfView,
        onToggleMirrorSelfView,
    };

    // Task 17.8 — Minimized mode: collapses the meeting stage to one floating tile (keeps audio alive).
    if (minimized) {
        return (
            <>
                <div className="flex-1 min-h-0 flex items-center justify-center p-6">
                    <div className="text-center space-y-2 text-slate-400">
                        <p className="text-sm font-medium text-slate-200">Meeting minimized</p>
                        <button
                            type="button"
                            onClick={onRestoreMinimized}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer"
                        >
                            <Maximize2 className="w-3.5 h-3.5" />
                            Return to meeting
                        </button>
                    </div>
                </div>
                <div className="fixed bottom-24 right-4 w-72 aspect-video rounded-2xl overflow-hidden bg-slate-900 border-2 border-slate-700 shadow-2xl z-40">
                    {mainVideo ? (
                        renderTile(mainVideo, { isScreenShare: isScreenShareVideo(mainVideo), compact: true })
                    ) : !hideSelfView ? (
                        <SelfView {...selfViewProps} />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-slate-900 text-slate-300 text-xs">
                            <EyeOff className="w-5 h-5 text-slate-400" />
                            <span>Your video is hidden</span>
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={onRestoreMinimized}
                        aria-label="Expand meeting"
                        title="Expand meeting"
                        className="absolute top-2 left-2 p-1.5 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-white transition cursor-pointer z-30"
                    >
                        <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                </div>
                {offscreenVideos.map((video) => (
                    <OffscreenAudio key={`audio-${video.key || video.socketId}`} stream={video.stream} />
                ))}
            </>
        );
    }

    return (
        <>
            <div
                className={`flex-1 min-h-0 px-3 sm:px-4 pt-1 pb-1 flex items-center justify-center overflow-hidden transition-[padding] duration-200 ${
                    panelOpen ? "lg:pr-[26rem]" : ""
                }`}
            >
                {!isGrid && effectiveLayout === "sidebar" ? (
                    <div className="w-full h-full flex flex-col lg:flex-row gap-3 sm:gap-4 min-h-0">
                        <div className="flex-1 min-w-0 min-h-0">
                            {mainIsSelf ? (
                                <SelfView {...selfViewProps} />
                            ) : (
                                renderTile(mainVideo, { isScreenShare: isScreenShareVideo(mainVideo), compact: false })
                            )}
                        </div>
                        {(!hideSelfView || stripVideos.length > 0) && (
                            <div className="flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto lg:w-64 shrink-0 lg:pr-1">
                                {!hideSelfView && !mainIsSelf && (
                                    <div className="w-44 lg:w-full shrink-0 aspect-video">
                                        <SelfView {...selfViewProps} />
                                    </div>
                                )}
                                {stripVideos.map((video) => (
                                    <div key={video.key || video.socketId} className="w-44 lg:w-full shrink-0">
                                        {renderTile(video, { isScreenShare: isScreenShareVideo(video), compact: true })}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : !isGrid && effectiveLayout === "speaker" ? (
                    <div className="w-full h-full flex flex-col gap-3 sm:gap-4 min-h-0">
                        <div className="flex-1 min-w-0 min-h-0">
                            {mainIsSelf ? (
                                <SelfView {...selfViewProps} />
                            ) : (
                                renderTile(mainVideo, { isScreenShare: isScreenShareVideo(mainVideo), compact: false })
                            )}
                        </div>
                        {(!hideSelfView || stripVideos.length > 0) && (
                            <div className="flex gap-2.5 overflow-x-auto shrink-0 pb-1">
                                {!hideSelfView && !mainIsSelf && (
                                    <div className="w-40 sm:w-48 shrink-0 aspect-video ml-auto">
                                        <SelfView {...selfViewProps} />
                                    </div>
                                )}
                                {stripVideos.map((video, index) => (
                                    <div
                                        key={video.key || video.socketId}
                                        className={`w-40 sm:w-48 shrink-0 ${
                                            (hideSelfView || mainIsSelf) && index === 0 ? "ml-auto" : ""
                                        } ${index === stripVideos.length - 1 ? "mr-auto" : ""}`}
                                    >
                                        {renderTile(video, { isScreenShare: isScreenShareVideo(video), compact: true })}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : gridItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-3 px-6 py-8 rounded-2xl bg-slate-900/90 border border-slate-800 text-center max-w-sm">
                        <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center text-slate-300">
                            <EyeOff className="w-6 h-6" />
                        </div>
                        <p className="text-base font-semibold text-white">Your video is hidden</p>
                        <p className="text-xs text-slate-400">
                            Others can still see your camera if it is on.
                        </p>
                        {onShowSelfView && (
                            <button
                                type="button"
                                onClick={onShowSelfView}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition cursor-pointer"
                            >
                                <Eye className="w-3.5 h-3.5" />
                                Show self view
                            </button>
                        )}
                    </div>
                ) : (
                    <div
                        className="relative w-full h-full flex items-center gap-2"
                        onTouchStart={handleGridTouchStart}
                        onTouchEnd={handleGridTouchEnd}
                    >
                        {pageCount > 1 && (
                            <button
                                type="button"
                                onClick={() => setPage(Math.max(0, currentPage - 1))}
                                disabled={currentPage === 0}
                                aria-label="Previous page"
                                className="shrink-0 p-2 rounded-full bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                            >
                                <ChevronLeft className="w-5 h-5" />
                            </button>
                        )}
                        <div ref={gridRef} className="relative flex-1 h-full min-w-0 flex items-center justify-center">
                            {tileWidth > 0 && (
                                <div
                                    className="flex flex-wrap justify-center content-center"
                                    style={{
                                        gap: `${GRID_GAP_PX}px`,
                                        width: cols * tileWidth + GRID_GAP_PX * (cols - 1),
                                    }}
                                >
                                    {pageItems.map((item) => (
                                        <div key={item.key} className="transition-all duration-300" style={{ width: tileWidth, height: tileHeight }}>
                                            {item.isSelf ? (
                                                <SelfView {...selfViewProps} />
                                            ) : (
                                                renderTile(item.video, { isScreenShare: isScreenShareVideo(item.video), compact: false })
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                            {pageCount > 1 && (
                                <div className="absolute top-0 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-slate-900/90 border border-slate-700 text-xs text-slate-200">
                                    Page {currentPage + 1} of {pageCount}
                                </div>
                            )}
                        </div>
                        {pageCount > 1 && (
                            <button
                                type="button"
                                onClick={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
                                disabled={currentPage >= pageCount - 1}
                                aria-label="Next page"
                                className="shrink-0 p-2 rounded-full bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                            >
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {offscreenVideos.map((video) => (
                <OffscreenAudio key={`audio-${video.key || video.socketId}`} stream={video.stream} />
            ))}
        </>
    );
}
