import React from "react";
import { MicOff, MonitorUp } from "lucide-react";
import RoleBadge from "../RoleBadge";
import { initialsOf } from "../../utils/meetingFormat";

// A remote participant's tile: video, or picture/initials when the camera is off (Task 12.2).
export default function VideoTile({ video, name, avatar, role, isGuest, status, compact }) {
    const hasLiveVideo = Boolean(
        video.stream?.getVideoTracks?.().some((t) => t.readyState === "live" && t.enabled)
    );
    const showVideo = status
        ? Boolean(status.cameraOn || status.screenSharing)
        : hasLiveVideo;
    const isMuted = status ? !status.micOn : false;
    const isSharing = Boolean(status?.screenSharing);
    const displayName = name || "Unknown";

    return (
        <div
            className={`relative min-h-0 rounded-xl overflow-hidden bg-slate-900 border border-slate-800 shadow-xl ${
                compact ? "aspect-video" : "h-full"
            }`}
        >
            <video
                data-socket={video.socketId}
                ref={(ref) => {
                    if (ref && video.stream) {
                        ref.srcObject = video.stream;
                    }
                }}
                autoPlay
                playsInline
                className={`w-full h-full ${isSharing ? "object-contain bg-black" : "object-cover"} ${showVideo ? "" : "opacity-0"}`}
            />
            {!showVideo && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                    {avatar ? (
                        <img
                            src={avatar}
                            alt={displayName}
                            className="w-20 h-20 rounded-full object-cover border-2 border-slate-700"
                        />
                    ) : (
                        <div className="w-20 h-20 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-2xl font-semibold text-white">
                            {initialsOf(displayName)}
                        </div>
                    )}
                </div>
            )}
            {isSharing && (
                <div className="absolute top-3 right-3 flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600/90 text-white text-[11px] font-medium">
                    <MonitorUp className="w-3.5 h-3.5" />
                    Sharing
                </div>
            )}
            <div className="absolute bottom-3 left-3 flex items-center gap-1.5 max-w-[85%] px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700">
                {isMuted && (
                    <MicOff aria-label="Muted" className="w-3.5 h-3.5 text-red-400 shrink-0" />
                )}
                <span className="text-xs text-white font-medium truncate">
                    {displayName}
                </span>
                <RoleBadge role={role} isGuest={isGuest} />
            </div>
        </div>
    );
}
