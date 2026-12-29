import React from "react";
import { votePercent } from "../../utils/polls";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Task 20.3 — Counts and percentages per option.
// Turnout and names are for host and co-hosts only; the server never sends them to anyone else.
// Task 20.4 — Turnout compares with who is here right now, so it is dropped once the poll has ended.
export default function PollResults({ poll, results, showHostDetails = false }) {
    const { counts, voterCount, presentCount, presentVoterCount } = results;
    const voters = showHostDetails && !poll.anonymous ? results.voters : null;
    const isEnded = poll.status === "ended";
    const showTurnout = showHostDetails && !isEnded && presentCount !== undefined;
    const votersWhoLeft = showTurnout ? voterCount - presentVoterCount : 0;

    return (
        <div>
            <div className="flex items-baseline justify-between gap-2 text-xs">
                <h4 className="font-medium text-[#a8c7fa]">{isEnded ? "Final results" : "Results"}</h4>
                <span className="text-right text-[#9aa0a6] tabular-nums">
                    {showTurnout
                        ? `${presentVoterCount} of ${presentCount} here voted${votersWhoLeft > 0 ? `, plus ${votersWhoLeft} who left` : ""}`
                        : plural(voterCount, "voter")}
                </span>
            </div>
            <ul className="mt-3 space-y-3">
                {poll.options.map(({ id, text }) => {
                    const count = counts[id] || 0;
                    const percent = votePercent(count, voterCount);
                    const names = voters?.[id] || [];
                    return (
                        <li key={id}>
                            <div className="flex items-baseline justify-between gap-3 text-sm text-[#e3e3e3]">
                                <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
                                <span className="shrink-0 text-xs text-[#c4c7c5] tabular-nums">
                                    {plural(count, "vote")} · {percent}%
                                </span>
                            </div>
                            <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-[#444746] overflow-hidden">
                                <div
                                    className="h-full rounded-full bg-[#a8c7fa] transition-[width] duration-300 motion-reduce:transition-none"
                                    style={{ width: `${percent}%` }}
                                />
                            </div>
                            {names.length > 0 && (
                                <p className="mt-1 text-xs text-[#9aa0a6] [overflow-wrap:anywhere]">{names.join(", ")}</p>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
