import React from "react";

// Task 15.5 — Shown after 30 seconds without a successful reconnect.
export function ConnectionLostScreen({ onRejoin, onBackHome }) {
    return (
        <div className="flex flex-col items-center justify-center min-h-screen px-4">
            <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
                <h2 className="text-2xl font-bold text-white">Connection lost</h2>
                <p className="text-sm text-slate-400">
                    We couldn&apos;t reconnect within 30 seconds. Check your internet connection and try rejoining.
                </p>
                <div className="flex items-center justify-center gap-3 pt-1">
                    <button
                        type="button"
                        onClick={onRejoin}
                        className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white transition cursor-pointer"
                    >
                        Rejoin
                    </button>
                    <button
                        type="button"
                        onClick={onBackHome}
                        className="px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white transition cursor-pointer"
                    >
                        Back to Home
                    </button>
                </div>
            </div>
        </div>
    );
}

// Task 8.1 — Waiting person's screen with their own camera preview.
export function WaitingRoomScreen({ title, message, username, videoRef, onLeave }) {
    return (
        <div className="flex flex-col items-center justify-center min-h-screen px-4 py-8">
            <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
                <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                        Waiting room
                    </p>
                    <h1 className="text-xl font-bold text-white truncate">
                        {title || "LoopTalk meeting"}
                    </h1>
                </div>

                <div className="relative rounded-xl overflow-hidden bg-slate-800 border border-slate-700 aspect-video">
                    <video
                        ref={videoRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-full object-cover scale-x-[-1]"
                    />
                    <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full bg-slate-900/90 border border-slate-700">
                        <span className="text-xs text-white font-medium">{username}</span>
                    </div>
                </div>

                <div className="flex items-center justify-center gap-2.5">
                    <div className="w-4 h-4 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin shrink-0" />
                    <p className="text-sm font-medium text-slate-200">{message}</p>
                </div>

                <button
                    type="button"
                    onClick={onLeave}
                    className="w-full px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white transition cursor-pointer"
                >
                    Leave
                </button>
            </div>
        </div>
    );
}
