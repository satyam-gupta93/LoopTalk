import React, { useEffect, useRef, useState } from "react";
import { Hand, Info } from "lucide-react";
import { initialsOf, tileTintOf } from "../../utils/meetingFormat";
import TimerChip from "./TimerChip";

const formatClock = (date) =>
    date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

function MiniAvatar({ person, sizeClass, extraClass = "" }) {
    if (person.avatar) {
        return (
            <img
                src={person.avatar}
                alt={person.name}
                className={`${sizeClass} rounded-full object-cover ring-1 ring-[#1f1f1f] ${extraClass}`}
            />
        );
    }
    return (
        <span
            className={`${sizeClass} rounded-full flex items-center justify-center font-semibold text-white ring-1 ring-[#1f1f1f] ${extraClass}`}
            style={{ backgroundColor: tileTintOf(person.name).avatar }}
        >
            {initialsOf(person.name)[0]}
        </span>
    );
}

// Meet-style top bar: clock, meeting code with invite info, and a clustered-avatar People chip.
export default function MeetingHeader({
    meetingCode,
    title,
    participantCount,
    previewPeople = [],
    waitingCount = 0,
    handCount = 0,
    participantsOpen = false,
    timer = null,
    onOpenTimer,
    onCopyInvite,
    onToggleParticipants,
}) {
    const [now, setNow] = useState(() => new Date());
    const [infoOpen, setInfoOpen] = useState(false);
    const infoRef = useRef(null);

    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 15000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (!infoOpen) return;
        const onPointerDown = (e) => {
            if (infoRef.current && !infoRef.current.contains(e.target)) setInfoOpen(false);
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") setInfoOpen(false);
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [infoOpen]);

    const avatars = previewPeople.slice(0, 3);

    return (
        <div className="relative z-30 shrink-0 h-12 px-3 sm:px-5 flex items-center justify-between gap-3 text-slate-100">
            <div ref={infoRef} className="relative flex items-center gap-2 min-w-0 text-sm sm:text-base">
                <span className="font-semibold tabular-nums">{formatClock(now)}</span>
                <span className="text-slate-600">|</span>
                <span className="font-medium truncate">{meetingCode}</span>
                <button
                    type="button"
                    onClick={() => setInfoOpen((prev) => !prev)}
                    aria-label="Meeting details"
                    aria-expanded={infoOpen}
                    className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                >
                    <Info className="w-4 h-4" />
                </button>
                {infoOpen && (
                    <div className="absolute top-full left-0 mt-2 w-72 p-4 rounded-2xl bg-[#1f1f1f] border border-[#333537] shadow-2xl">
                        <p className="text-sm font-semibold text-white truncate">{title || "LoopTalk Meeting"}</p>
                        <p className="mt-1 text-xs text-slate-400">Meeting code</p>
                        <p className="text-sm font-mono text-slate-100">{meetingCode}</p>
                        <button
                            type="button"
                            onClick={() => {
                                setInfoOpen(false);
                                onCopyInvite?.();
                            }}
                            className="mt-3 w-full py-2 rounded-lg bg-[#1a73e8] hover:bg-[#185abc] text-sm font-semibold text-white transition cursor-pointer"
                        >
                            Copy joining info
                        </button>
                    </div>
                )}
            </div>
            <div className="shrink-0 flex items-center gap-2">
                <TimerChip timer={timer} onOpen={onOpenTimer} />
                <button
                    type="button"
                    onClick={onToggleParticipants}
                    aria-label={[
                        `${participantCount} participants`,
                        waitingCount > 0 && `${waitingCount} waiting`,
                        handCount > 0 && `${handCount} ${handCount === 1 ? "hand" : "hands"} raised`,
                    ].filter(Boolean).join(", ")}
                    title="People"
                    className={`relative flex items-center gap-2 h-9 pl-2 pr-3.5 rounded-full border transition cursor-pointer ${
                        participantsOpen
                            ? "bg-[#a8c7fa]/20 border-[#a8c7fa]/40 text-[#a8c7fa]"
                            : "bg-[#1f1f1f] hover:bg-[#333537] border-white/5 text-[#e3e3e3]"
                    }`}
                >
                    {avatars.length >= 3 ? (
                        <span className="relative w-7 h-7 shrink-0" aria-hidden="true">
                            <MiniAvatar person={avatars[0]} sizeClass="w-3.5 h-3.5 text-[8px]" extraClass="absolute top-0 left-1/2 -translate-x-1/2 z-10" />
                            <MiniAvatar person={avatars[1]} sizeClass="w-3.5 h-3.5 text-[8px]" extraClass="absolute bottom-0 left-0" />
                            <MiniAvatar person={avatars[2]} sizeClass="w-3.5 h-3.5 text-[8px]" extraClass="absolute bottom-0 right-0" />
                        </span>
                    ) : avatars.length === 2 ? (
                        <span className="flex items-center -space-x-1.5 shrink-0" aria-hidden="true">
                            <MiniAvatar person={avatars[0]} sizeClass="w-5 h-5 text-[10px]" />
                            <MiniAvatar person={avatars[1]} sizeClass="w-5 h-5 text-[10px]" />
                        </span>
                    ) : avatars.length === 1 ? (
                        <MiniAvatar person={avatars[0]} sizeClass="w-5 h-5 text-[10px]" />
                    ) : null}
                    <span className="text-sm font-semibold tabular-nums">{participantCount}</span>
                    {waitingCount > 0 && (
                        <span
                            aria-label={`${waitingCount} waiting`}
                            className="absolute -top-1 -left-1 min-w-5 h-5 px-1 bg-amber-500 text-slate-950 rounded-full flex items-center justify-center text-[11px] font-bold shadow"
                        >
                            +{waitingCount}
                        </span>
                    )}
                    {handCount > 0 && (
                        <span
                            aria-hidden="true"
                            className="-mr-1.5 h-5 px-1.5 shrink-0 bg-[#fdd663] text-[#202124] rounded-full flex items-center justify-center gap-0.5 text-[11px] font-bold tabular-nums"
                        >
                            <Hand className="w-3 h-3" />
                            {handCount}
                        </span>
                    )}
                </button>
            </div>
        </div>
    );
}
