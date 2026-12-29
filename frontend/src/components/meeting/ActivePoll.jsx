import React, { useState } from "react";
import { Check, CircleCheck, CircleStop, Share2 } from "lucide-react";
import PollResults from "./PollResults";

const OUTLINE_BUTTON_CLASS =
    "w-full flex items-center justify-center gap-2 py-2 rounded-full border border-[#8e918f] hover:bg-[#333537] text-sm font-medium transition cursor-pointer disabled:opacity-50";

const sameOptions = (a, b) => a.length === b.length && a.every((id) => b.includes(id));

// Task 20.2 — The poll everyone is voting on. Options stay open after voting, so changing a vote is just
// picking something else and submitting again.
// Task 20.4 — Once it ends, the options give way to the final results, for those who may see them.
export default function ActivePoll({ poll, votedOptionIds, busy, onVote, results, canManage, onShareResults, onEnd }) {
    const [draft, setDraft] = useState(null); // unsubmitted choice; null follows the submitted vote
    const isEnded = poll.status === "ended";
    const isMultiple = poll.type === "multiple";
    const selected = draft ?? votedOptionIds ?? [];
    const isSubmitted = Boolean(votedOptionIds) && sameOptions(selected, votedOptionIds);

    const toggle = (id) => {
        if (!isMultiple) setDraft([id]);
        else setDraft(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]);
    };

    const resultsSection = results && (
        <div className="mt-4 pt-4 border-t border-[#444746]">
            <PollResults poll={poll} results={results} showHostDetails={canManage} />
            {canManage && (poll.resultsShared ? (
                <p className="mt-4 text-center text-xs text-[#9aa0a6]">Totals are shared with everyone.</p>
            ) : (
                <button
                    type="button"
                    onClick={onShareResults}
                    disabled={busy}
                    title="Show the totals to everyone, without names"
                    className={`${OUTLINE_BUTTON_CLASS} mt-4 text-[#a8c7fa]`}
                >
                    <Share2 className="w-4 h-4" />
                    Share results
                </button>
            ))}
        </div>
    );

    if (isEnded) {
        const ownAnswer = poll.options.filter(({ id }) => votedOptionIds?.includes(id)).map(({ text }) => text).join(", ");
        return (
            <section aria-label="Ended poll" className="rounded-2xl bg-[#282a2c] p-4">
                <p className="text-xs font-medium text-[#9aa0a6]">Poll ended</p>
                <h3 className="mt-1 text-sm font-medium text-[#e3e3e3] [overflow-wrap:anywhere]">{poll.question}</h3>
                <p className="mt-1 text-xs text-[#9aa0a6] [overflow-wrap:anywhere]">
                    {ownAnswer ? `You voted: ${ownAnswer}` : "You didn't vote."}
                </p>
                {resultsSection}
                {!canManage && !poll.resultsShared && (
                    <p className="mt-3 text-xs text-[#9aa0a6]">The host hasn't shared the results.</p>
                )}
                {canManage && (
                    <p className="mt-3 text-center text-xs text-[#9aa0a6]">Saved in the host's meeting history.</p>
                )}
            </section>
        );
    }

    return (
        <section aria-label="Active poll" className="rounded-2xl bg-[#282a2c] p-4">
            <p className="text-xs font-medium text-[#a8c7fa]">Active poll</p>
            <h3 className="mt-1 text-sm font-medium text-[#e3e3e3] [overflow-wrap:anywhere]">{poll.question}</h3>
            <p className="mt-1 text-xs text-[#9aa0a6]">
                {isMultiple ? "Choose one or more" : "Choose one"}
                {poll.anonymous ? " · Anonymous" : " · Hosts can see your answer"}
            </p>

            <div role={isMultiple ? "group" : "radiogroup"} aria-label={poll.question} className="mt-3 space-y-2">
                {poll.options.map(({ id, text }) => {
                    const isSelected = selected.includes(id);
                    return (
                        <button
                            key={id}
                            type="button"
                            role={isMultiple ? "checkbox" : "radio"}
                            aria-checked={isSelected}
                            disabled={busy}
                            onClick={() => toggle(id)}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left text-sm text-[#e3e3e3] transition cursor-pointer disabled:cursor-wait ${
                                isSelected ? "border-[#a8c7fa] bg-[#a8c7fa]/15" : "border-[#444746] hover:bg-[#333537]"
                            }`}
                        >
                            <span
                                className={`w-5 h-5 shrink-0 flex items-center justify-center border-2 ${isMultiple ? "rounded" : "rounded-full"} ${
                                    isSelected ? "border-[#a8c7fa] bg-[#a8c7fa] text-[#062e6f]" : "border-[#8e918f]"
                                }`}
                            >
                                {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                            </span>
                            <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
                        </button>
                    );
                })}
            </div>

            <div className="mt-4" aria-live="polite">
                {isSubmitted ? (
                    <div>
                        <p className="flex items-center gap-2 text-sm font-medium text-[#81c995]">
                            <CircleCheck className="w-4 h-4 shrink-0" />
                            Vote submitted
                        </p>
                        <p className="mt-1 text-xs text-[#9aa0a6]">You can change it until the poll ends.</p>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => onVote(selected, () => setDraft(null))}
                        disabled={selected.length === 0 || busy}
                        className="w-full py-2.5 rounded-full bg-[#a8c7fa] hover:bg-[#8ab4f8] text-sm font-medium text-[#062e6f] transition cursor-pointer disabled:bg-[#333537] disabled:text-[#9aa0a6] disabled:cursor-not-allowed"
                    >
                        {busy ? "Submitting..." : votedOptionIds ? "Change vote" : "Submit vote"}
                    </button>
                )}
            </div>

            {resultsSection}
            {canManage && (
                <button type="button" onClick={onEnd} disabled={busy} className={`${OUTLINE_BUTTON_CLASS} mt-3 text-[#f28b82]`}>
                    <CircleStop className="w-4 h-4" />
                    End poll
                </button>
            )}
        </section>
    );
}
