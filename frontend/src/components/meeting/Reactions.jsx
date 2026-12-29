import React, { useState } from "react";
import { SmilePlus } from "lucide-react";
import EmojiPicker from "./EmojiPicker";
import { REACTIONS } from "../../utils/reactions";

// Both overlays ignore the pointer, so they never get in the way of controls.
// Task 19.3 — With "Reduce motion" on, the motion-reduce: classes line the reactions up as still badges.

const BurstCount = ({ count }) =>
    count > 1 ? (
        <span className="ml-1 px-1.5 py-0.5 rounded-full bg-[#1f1f1f]/85 text-xs font-semibold leading-none text-[#e3e3e3] tabular-nums">
            ×{count}
        </span>
    ) : null;

// Floats up the right side of the sender's own tile, clear of the name label and their face.
export function TileReactions({ reactions }) {
    if (!reactions?.length) return null;
    return (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none z-10 motion-reduce:inset-x-3 motion-reduce:top-2 motion-reduce:bottom-11 motion-reduce:flex motion-reduce:flex-wrap motion-reduce:justify-end motion-reduce:content-end motion-reduce:gap-1">
            {reactions.map(({ id, emoji, count, column, row }) => (
                <div
                    key={id}
                    className="reaction-float absolute inset-y-0 flex items-end pb-3 text-3xl leading-none motion-reduce:static motion-reduce:shrink-0 motion-reduce:items-center motion-reduce:px-2 motion-reduce:py-1 motion-reduce:rounded-full motion-reduce:bg-[#1f1f1f]/85 motion-reduce:text-xl"
                    style={{ right: `calc(4% + ${column * 4.75}rem)`, bottom: `${row * 2.5}rem` }}
                >
                    {emoji}
                    <BurstCount count={count} />
                </div>
            ))}
        </div>
    );
}

// Floats up the left edge of the meeting with the sender's name. Sits under the top and bottom bars.
export function ScreenReactions({ reactions }) {
    if (reactions.length === 0) return null;
    return (
        <div aria-hidden="true" className="absolute inset-x-0 top-12 bottom-20 overflow-hidden pointer-events-none z-[15] motion-reduce:flex motion-reduce:flex-col motion-reduce:items-start motion-reduce:justify-end motion-reduce:gap-1.5 motion-reduce:px-5 motion-reduce:pb-12">
            {reactions.map(({ id, emoji, name, count, column, row }) => (
                <div
                    key={id}
                    className="reaction-float absolute inset-y-0 flex flex-col items-center justify-end gap-1 pb-12 motion-reduce:static motion-reduce:shrink-0 motion-reduce:flex-row motion-reduce:px-2 motion-reduce:py-1 motion-reduce:rounded-full motion-reduce:bg-[#1f1f1f]/85"
                    style={{ left: `calc(2% + ${column * 8.5}rem)`, bottom: `${row * 5}rem` }}
                >
                    <span className="flex items-end text-4xl leading-none motion-reduce:items-center motion-reduce:text-2xl">
                        {emoji}
                        <BurstCount count={count} />
                    </span>
                    <span className="max-w-32 truncate px-2 py-0.5 rounded-full bg-[#1f1f1f]/85 text-xs font-medium text-[#e3e3e3] motion-reduce:bg-transparent">
                        {name}
                    </span>
                </div>
            ))}
        </div>
    );
}

export function ReactionPicker({ onPick, className = "" }) {
    const [moreOpen, setMoreOpen] = useState(false);

    return (
        <div className={`flex flex-col items-center gap-2 ${className}`}>
            {moreOpen && <EmojiPicker onPick={onPick} />}
            <div role="group" aria-label="Reactions" className="flex items-center gap-0.5 max-w-[calc(100vw-1.5rem)] overflow-x-auto p-1.5 rounded-full bg-[#1f1f1f] border border-[#333537] shadow-2xl">
                {REACTIONS.map(({ id, emoji, label }) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => onPick(id)}
                        aria-label={label}
                        title={label}
                        className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-2xl leading-none hover:bg-[#333537] active:scale-90 transition cursor-pointer"
                    >
                        {emoji}
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => setMoreOpen((open) => !open)}
                    aria-label="More emojis"
                    aria-expanded={moreOpen}
                    title="More emojis"
                    className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition cursor-pointer ${
                        moreOpen ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#e3e3e3] hover:bg-[#333537]"
                    }`}
                >
                    <SmilePlus className="w-5 h-5" />
                </button>
            </div>
        </div>
    );
}
