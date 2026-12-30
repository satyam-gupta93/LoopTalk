import React from "react";
import { Pause, Timer } from "lucide-react";
import useCountdown from "../../hooks/useCountdown";
import { formatTimeLeft } from "../../utils/meetingFormat";

// Task 22.1 — Time left, always visible in the top bar. Opens the timer panel.
// Task 22.2 — Stays as "Time is up" until the host resets it or starts another.
export default function TimerChip({ timer, onOpen }) {
    const { secondsLeft, status } = useCountdown(timer);
    if (!status) return null;
    const timeLeft = formatTimeLeft(secondsLeft);
    const labels = {
        running: `Meeting timer, ${timeLeft} left`,
        paused: `Meeting timer paused, ${timeLeft} left`,
        ended: "Meeting timer, time is up",
    };
    const isEnded = status === "ended";
    return (
        <button
            type="button"
            onClick={onOpen}
            title={status === "paused" ? "Meeting timer (paused)" : "Meeting timer"}
            aria-label={labels[status]}
            className={`flex items-center gap-2 h-9 pl-0.5 pr-3.5 rounded-full text-sm font-medium tabular-nums whitespace-nowrap transition cursor-pointer ${
                isEnded ? "bg-[#f9dedc] text-[#8c1d18] hover:bg-[#f2b8b5]" : "bg-[#d7b7fd] text-[#4a148c] hover:bg-[#e2caff]"
            }`}
        >
            <span className={`w-8 h-8 rounded-full flex items-center justify-center ${isEnded ? "bg-[#8c1d18] text-[#f9dedc]" : "bg-[#4a148c] text-[#e9d7fe]"}`}>
                {status === "paused" ? <Pause className="w-4 h-4" fill="currentColor" /> : <Timer className="w-5 h-5" />}
            </span>
            {isEnded ? "Time is up" : timeLeft}
        </button>
    );
}
