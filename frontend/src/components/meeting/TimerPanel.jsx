import React, { useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, Pause, Play, Plus, RotateCcw, Square, Volume2, VolumeX, X } from "lucide-react";
import useCountdown from "../../hooks/useCountdown";
import { formatTimeLeft } from "../../utils/meetingFormat";

// The server enforces the same limit (backend/src/utils/meetingTimer.js).
const MAX_MINUTES = 180;
const ICON_BUTTON_CLASS =
    "p-2 shrink-0 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer";
const PRIMARY_BUTTON_CLASS =
    "h-12 flex-1 flex items-center justify-center gap-3 rounded-xl bg-[#a8c7fa] hover:bg-[#8ab4f8] text-sm font-medium text-[#062e6f] transition cursor-pointer disabled:bg-[#333537] disabled:text-[#9aa0a6] disabled:cursor-not-allowed";

// A large number that can be typed or changed with the arrows.
function NumberStepper({ label, value, max, disabled, onChange }) {
    const clamp = (number) => Math.min(max, Math.max(0, number));
    const arrows = [
        { step: 1, name: `More ${label.toLowerCase()}`, icon: <ChevronUp className="w-4 h-4" strokeWidth={3} /> },
        { step: -1, name: `Fewer ${label.toLowerCase()}`, icon: <ChevronDown className="w-4 h-4" strokeWidth={3} /> },
    ];
    return (
        <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
                <input
                    type="text"
                    inputMode="numeric"
                    aria-label={label}
                    value={value}
                    disabled={disabled}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, ""))))}
                    onKeyDown={(e) => {
                        const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
                        if (!step) return;
                        e.preventDefault();
                        onChange(clamp(value + step));
                    }}
                    className="w-full min-w-0 h-14 rounded-md bg-[#1b1b1b] border border-transparent focus:border-[#a8c7fa] text-center text-4xl tabular-nums text-[#e3e3e3] focus:outline-none"
                />
                <div className="shrink-0 flex flex-col">
                    {arrows.map(({ step, name, icon }) => (
                        <button
                            key={step}
                            type="button"
                            onClick={() => onChange(clamp(value + step))}
                            disabled={disabled || clamp(value + step) === value}
                            aria-label={name}
                            className="p-1.5 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                            {icon}
                        </button>
                    ))}
                </div>
            </div>
            <p className="mt-1 pl-2 text-xs text-[#c4c7c5]">{label}</p>
        </div>
    );
}

function StartTimerForm({ busy, onStart }) {
    const [minutes, setMinutes] = useState(5);
    const [seconds, setSeconds] = useState(0);
    const total = minutes * 60 + seconds;
    const isTooLong = total > MAX_MINUTES * 60;

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                onStart(total);
            }}
        >
            <div className="flex gap-2">
                <NumberStepper label="Minutes" value={minutes} max={MAX_MINUTES} disabled={busy} onChange={setMinutes} />
                <NumberStepper label="Seconds" value={seconds} max={59} disabled={busy} onChange={setSeconds} />
            </div>
            {isTooLong && <p role="alert" className="mt-2 text-xs text-[#f28b82]">The timer can be at most {MAX_MINUTES} minutes.</p>}
            <div className="mt-4 flex">
                <button type="submit" disabled={busy || total === 0 || isTooLong} className={PRIMARY_BUTTON_CLASS}>
                    {busy ? "Starting..." : "Start"}
                </button>
            </div>
        </form>
    );
}

// Task 22.1 — Everyone sees the time left here. Only host and co-hosts can start and control a timer.
// Task 22.2 — Pause, resume, stop and add a minute. The sound button only changes this device.
export default function TimerPanel({ timer, canManage, soundMuted, onToggleSound, onSend, onBack, onClose }) {
    const { secondsLeft, status } = useCountdown(timer);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const send = async (event, payload) => {
        if (busy) return;
        setBusy(true);
        setError("");
        const res = await onSend(event, payload);
        setBusy(false);
        if (!res.ok) setError(res.message);
    };
    // Each change names its timer, so it can't affect one that has replaced it.
    const change = (event) => send(event, { timerId: timer.id });

    const soundLabel = soundMuted ? "Turn on the timer sound on this device" : "Mute the timer sound on this device";
    return (
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50 text-left">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <div className="flex items-center gap-1 min-w-0">
                    <button type="button" onClick={onBack} aria-label="Back to meeting tools" title="Back" className={`${ICON_BUTTON_CLASS} -ml-2`}>
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <h2 className="text-lg font-medium text-[#e3e3e3]">Timer</h2>
                </div>
                <button type="button" onClick={onClose} aria-label="Close timer" className={ICON_BUTTON_CLASS}>
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-5">
                <p className="rounded-2xl bg-[#282a2c] px-4 py-4 text-sm text-[#e3e3e3]">
                    {canManage ? "Everyone can see the timer. Hosts can control it." : "Everyone can see the timer. Only hosts can control it."}
                </p>

                <section aria-label="Meeting timer" className="mt-3 rounded-2xl bg-[#282a2c]">
                    <div className="flex items-center justify-between gap-2 pl-4 pr-2 py-2 border-b-2 border-[#1f1f1f]">
                        <h3 className="text-sm font-medium text-[#e3e3e3]">Timer</h3>
                        <button
                            type="button"
                            onClick={onToggleSound}
                            aria-pressed={soundMuted}
                            aria-label={soundLabel}
                            title={soundLabel}
                            className={ICON_BUTTON_CLASS}
                        >
                            {soundMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                        </button>
                    </div>

                    <div className="p-3">
                        {status && (
                            <div className="h-[4.5rem] rounded-md bg-[#1b1b1b] flex flex-col items-center justify-center">
                                <p
                                    role="timer"
                                    className={`tabular-nums leading-none ${status === "ended" ? "text-3xl text-[#f28b82]" : "text-5xl text-[#c4c7c5]"}`}
                                >
                                    {status === "ended" ? "Time is up" : formatTimeLeft(secondsLeft)}
                                </p>
                                {status === "paused" && <p className="mt-1 text-xs text-[#9aa0a6]">Paused</p>}
                            </div>
                        )}

                        {!status && !canManage && (
                            <p className="py-6 text-center text-sm text-[#9aa0a6]">No timer running</p>
                        )}
                        {!status && canManage && <StartTimerForm busy={busy} onStart={(seconds) => send("start-timer", { seconds })} />}

                        {canManage && (status === "running" || status === "paused") && (
                            <>
                                <div className="mt-4 flex gap-2">
                                    {status === "running" ? (
                                        <button type="button" onClick={() => change("pause-timer")} disabled={busy} className={PRIMARY_BUTTON_CLASS}>
                                            <Pause className="w-4 h-4" fill="currentColor" /> Pause
                                        </button>
                                    ) : (
                                        <button type="button" onClick={() => change("resume-timer")} disabled={busy} className={PRIMARY_BUTTON_CLASS}>
                                            <Play className="w-4 h-4" fill="currentColor" /> Resume
                                        </button>
                                    )}
                                    <button type="button" onClick={() => change("reset-timer")} disabled={busy} className={PRIMARY_BUTTON_CLASS}>
                                        <Square className="w-3.5 h-3.5" fill="currentColor" /> Stop
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => change("add-timer-minute")}
                                    disabled={busy}
                                    className="mt-3 w-full h-10 flex items-center justify-center gap-2 rounded-xl bg-[#333537] hover:bg-[#444746] border border-[#444746] text-sm font-medium text-[#c4c7c5] transition cursor-pointer disabled:opacity-50"
                                >
                                    <Plus className="w-4 h-4" /> Add 1 minute
                                </button>
                            </>
                        )}
                        {canManage && status === "ended" && (
                            <div className="mt-4 flex">
                                <button type="button" onClick={() => change("reset-timer")} disabled={busy} className={PRIMARY_BUTTON_CLASS}>
                                    <RotateCcw className="w-4 h-4" /> Reset
                                </button>
                            </div>
                        )}
                        {error && <p role="alert" className="mt-3 text-xs text-[#f28b82]">{error}</p>}
                    </div>
                </section>
            </div>
        </div>
    );
}
