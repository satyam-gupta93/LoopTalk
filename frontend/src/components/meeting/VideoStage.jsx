import React from "react";
import { MicOff } from "lucide-react";
import RoleBadge from "../RoleBadge";
import VideoTile from "./VideoTile";
import { initialsOf } from "../../utils/meetingFormat";

const gridClassFor = (videos, participantMediaStatus) => {
    if (videos.length <= 1) {
        const someoneSharing = videos.some((v) => participantMediaStatus[v.socketId]?.screenSharing);
        return `grid-cols-1 auto-rows-fr ${someoneSharing ? "max-w-7xl" : "max-w-5xl"}`;
    }
    if (videos.length === 2) return "grid-cols-1 md:grid-cols-2 max-w-6xl auto-rows-fr";
    if (videos.length <= 4) return "grid-cols-1 sm:grid-cols-2 max-w-6xl auto-rows-fr";
    if (videos.length <= 9) return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-fr";
    return "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 auto-rows-min content-start";
};

// Lays out remote tiles and the floating self-view.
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
}) {
    const { name, avatar, role, isGuest, micOn, cameraOn, screenSharing } = self;

    return (
        <>
            <div className="flex-1 min-h-0 p-3 sm:p-4 pb-24 flex items-center justify-center overflow-y-auto">
                <div className={`w-full h-full grid gap-3 sm:gap-4 ${gridClassFor(videos, participantMediaStatus)}`}>
                    {videos.map((video) => (
                        <VideoTile
                            key={video.socketId}
                            video={video}
                            name={participants[video.socketId]}
                            avatar={participantAvatars[video.socketId]}
                            role={participantRoles[video.socketId]}
                            isGuest={Boolean(guestFlags[video.socketId])}
                            status={participantMediaStatus[video.socketId]}
                            compact={videos.length > 9}
                        />
                    ))}
                </div>
            </div>

            <div className="absolute bottom-24 right-4 w-44 h-28 sm:w-64 sm:h-40 rounded-xl overflow-hidden bg-slate-900 border-2 border-slate-800 shadow-2xl">
                <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full ${screenSharing ? "object-contain bg-black" : "object-cover"} ${cameraOn || screenSharing ? "" : "opacity-0"}`}
                />
                {!cameraOn && !screenSharing && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                        {avatar ? (
                            <img
                                src={avatar}
                                alt={name}
                                className="w-14 h-14 rounded-full object-cover border-2 border-slate-700"
                            />
                        ) : (
                            <div className="w-14 h-14 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-lg font-semibold text-white">
                                {initialsOf(name)}
                            </div>
                        )}
                    </div>
                )}
                <div className="absolute top-2 left-2 flex items-center gap-1.5 max-w-[92%] px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700">
                    {!micOn && (
                        <MicOff aria-label="Muted" className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    )}
                    <span className="text-xs text-white font-medium truncate">{name} (You)</span>
                    <RoleBadge role={role} isGuest={isGuest} />
                    {canRename && (
                        <button
                            type="button"
                            onClick={onRenameSelf}
                            className="text-[11px] text-emerald-400 hover:text-emerald-300 underline cursor-pointer shrink-0"
                        >
                            Rename
                        </button>
                    )}
                </div>
            </div>
        </>
    );
}
