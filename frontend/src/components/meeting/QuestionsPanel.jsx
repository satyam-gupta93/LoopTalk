import React, { useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, CircleCheck, CircleQuestionMark, CircleX, Highlighter, X } from "lucide-react";
import { formatChatTime } from "../../utils/meetingFormat";
import { askerName } from "../../utils/questions";

// The server enforces the same limit (backend/src/models/questionModel.js).
const MAX_QUESTION_LENGTH = 300;
const ICON_BUTTON_CLASS =
    "p-2 shrink-0 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer";

const SORT_OPTIONS = [
    { id: "votes", label: "Most votes" },
    { id: "newest", label: "Newest" },
];

const STATUS_LABELS = { answered: "Answered", dismissed: "Dismissed" };

function CardAction({ label, active = false, disabled, onClick, children }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            className={`p-1.5 rounded-full transition cursor-pointer ${
                active ? "bg-[#a8c7fa] text-[#062e6f] hover:bg-[#8ab4f8]" : "text-[#c4c7c5] hover:text-white hover:bg-[#444746]"
            }`}
        >
            {children}
        </button>
    );
}

function QuestionCard({ question, canManage, pending, onToggleUpvote, onToggleHighlight, onCloseQuestion }) {
    const { voteCount, hasVoted, voters, isHighlighted } = question;
    const voteLabel = `${voteCount} ${voteCount === 1 ? "vote" : "votes"}`;
    const isOpen = question.status === "open";
    return (
        <li className={`rounded-2xl bg-[#282a2c] p-4 ${isHighlighted ? "ring-1 ring-[#a8c7fa]" : ""}`}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate font-medium text-[#c4c7c5]">
                    {askerName(question)}
                    {question.isMine && " (You)"}
                </span>
                <span className="shrink-0 text-[#9aa0a6]">{formatChatTime(question.askedAt)}</span>
            </div>
            <p className="mt-1.5 text-sm text-[#e3e3e3] [overflow-wrap:anywhere]">{question.text}</p>
            {isOpen ? (
                <div className="mt-3 flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={onToggleUpvote}
                        disabled={pending}
                        aria-pressed={hasVoted}
                        aria-label={`Upvote, ${voteLabel}`}
                        title={hasVoted ? "Remove your upvote" : "Upvote"}
                        className={`flex items-center gap-1 pl-2 pr-3 py-1 rounded-full text-xs font-medium tabular-nums transition cursor-pointer ${
                            hasVoted
                                ? "bg-[#a8c7fa] text-[#062e6f] hover:bg-[#8ab4f8]"
                                : "bg-[#333537] text-[#e3e3e3] hover:bg-[#444746]"
                        }`}
                    >
                        <ChevronUp className="w-4 h-4" />
                        {voteCount}
                    </button>
                    {canManage && (
                        <div className="flex items-center gap-1">
                            <CardAction
                                label={isHighlighted ? "Remove highlight" : "Highlight for everyone"}
                                active={isHighlighted}
                                disabled={pending}
                                onClick={onToggleHighlight}
                            >
                                <Highlighter className="w-4 h-4" />
                            </CardAction>
                            <CardAction label="Mark as answered" disabled={pending} onClick={() => onCloseQuestion("answered")}>
                                <CircleCheck className="w-4 h-4" />
                            </CardAction>
                            <CardAction label="Dismiss" disabled={pending} onClick={() => onCloseQuestion("dismissed")}>
                                <CircleX className="w-4 h-4" />
                            </CardAction>
                        </div>
                    )}
                </div>
            ) : (
                <p className="mt-2 text-xs text-[#9aa0a6]">{STATUS_LABELS[question.status]} · {voteLabel}</p>
            )}
            {canManage && voters?.length > 0 && (
                <p className="mt-2 text-xs text-[#9aa0a6] [overflow-wrap:anywhere]">Upvoted by {voters.join(", ")}</p>
            )}
        </li>
    );
}

// Task 21.1 — Right side panel where anyone in the meeting asks the host a question.
// Task 21.2 — Everyone can upvote. Only host and co-hosts see who did.
// Task 21.3 — Host and co-hosts answer, dismiss or highlight. Closed questions collapse under the open ones.
// Task 21.4 — People can ask without showing their name.
export default function QuestionsPanel({
    questions,
    closedQuestions,
    sortBy,
    onChangeSort,
    canManage,
    pendingId,
    listError,
    onToggleUpvote,
    onToggleHighlight,
    onCloseQuestion,
    text,
    anonymous,
    canAsk,
    canSubmit,
    busy,
    error,
    onChangeText,
    onToggleAnonymous,
    onAsk,
    onBack,
    onClose,
}) {
    const [showClosed, setShowClosed] = useState(false);
    return (
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50 text-left">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <div className="flex items-center gap-1 min-w-0">
                    <button type="button" onClick={onBack} aria-label="Back to meeting tools" title="Back" className={`${ICON_BUTTON_CLASS} -ml-2`}>
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <h2 className="text-lg font-medium text-[#e3e3e3]">Q&A</h2>
                </div>
                <button type="button" onClick={onClose} aria-label="Close Q&A" className={ICON_BUTTON_CLASS}>
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-4">
                {listError && (
                    <p role="alert" className="mb-3 px-3 py-2 rounded-lg bg-[#f28b82]/10 text-xs text-[#f28b82]">{listError}</p>
                )}
                {questions.length > 1 && (
                    <div role="radiogroup" aria-label="Sort questions" className="mb-3 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#131314]">
                        {SORT_OPTIONS.map(({ id, label }) => (
                            <button
                                key={id}
                                type="button"
                                role="radio"
                                aria-checked={sortBy === id}
                                onClick={() => onChangeSort(id)}
                                className={`py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                    sortBy === id ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#c4c7c5] hover:text-white hover:bg-[#282a2c]"
                                }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                )}
                {questions.length > 0 ? (
                    <ul className="space-y-3">
                        {questions.map((question) => (
                            <QuestionCard
                                key={question.id}
                                question={question}
                                canManage={canManage}
                                pending={pendingId === question.id}
                                onToggleUpvote={() => onToggleUpvote(question)}
                                onToggleHighlight={() => onToggleHighlight(question)}
                                onCloseQuestion={(status) => onCloseQuestion(question, status)}
                            />
                        ))}
                    </ul>
                ) : (
                    <div className="pt-8 flex flex-col items-center text-center text-[#9aa0a6]">
                        <CircleQuestionMark className="w-10 h-10 mb-3 opacity-60" />
                        <p className="text-sm">{closedQuestions.length > 0 ? "No open questions" : "No questions yet"}</p>
                        <p className="mt-1 text-xs">Questions asked here are visible to everyone in the meeting.</p>
                    </div>
                )}
                {closedQuestions.length > 0 && (
                    <div className="mt-4">
                        <button
                            type="button"
                            onClick={() => setShowClosed((prev) => !prev)}
                            aria-expanded={showClosed}
                            className="w-full flex items-center justify-between gap-2 py-2 text-xs font-medium text-[#c4c7c5] hover:text-white transition cursor-pointer"
                        >
                            Answered and dismissed ({closedQuestions.length})
                            <ChevronDown className={`w-4 h-4 transition-transform ${showClosed ? "rotate-180" : ""}`} />
                        </button>
                        {showClosed && (
                            <ul className="mt-1 space-y-3">
                                {closedQuestions.map((question) => (
                                    <QuestionCard key={question.id} question={question} canManage={canManage} />
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </div>

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    onAsk();
                }}
                className="px-5 pt-3 pb-5 border-t border-white/10"
            >
                {canAsk && error && <p role="alert" className="mb-2 text-xs text-[#f28b82]">{error}</p>}
                {!canAsk && <p className="mb-2 text-xs text-[#c4c7c5]">The host has disabled questions.</p>}
                <textarea
                    rows={3}
                    value={text}
                    maxLength={MAX_QUESTION_LENGTH}
                    disabled={!canAsk}
                    readOnly={busy}
                    onChange={(e) => onChangeText(e.target.value)}
                    onKeyDown={(e) => {
                        // Enter sends, as in chat. While typing with an input method, Enter picks a word instead.
                        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        onAsk();
                    }}
                    aria-label="Your question"
                    placeholder="Ask a question"
                    className="w-full px-3 py-2.5 rounded-lg bg-[#282a2c] border border-[#444746] focus:border-[#a8c7fa] text-sm text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none resize-none disabled:opacity-50 disabled:cursor-not-allowed"
                />
                <button
                    type="button"
                    role="switch"
                    aria-checked={anonymous}
                    disabled={!canAsk || busy}
                    onClick={onToggleAnonymous}
                    className="mt-2 w-full flex items-start justify-between gap-3 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    <span className="min-w-0">
                        <span className="block text-sm font-medium text-[#e3e3e3]">Anonymous</span>
                        <span className="block mt-0.5 text-xs text-[#9aa0a6]">Nobody, including the host, can see your name.</span>
                    </span>
                    <span className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${anonymous ? "bg-[#a8c7fa]" : "bg-[#444746]"}`}>
                        <span className={`absolute top-0.5 h-4 w-4 rounded-full transition ${anonymous ? "left-4 bg-[#062e6f]" : "left-0.5 bg-white"}`} />
                    </span>
                </button>
                <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-xs text-[#9aa0a6] tabular-nums">{text.length}/{MAX_QUESTION_LENGTH}</span>
                    <button
                        type="submit"
                        disabled={!canSubmit}
                        className="px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#8ab4f8] text-sm font-medium text-[#062e6f] transition cursor-pointer disabled:bg-[#333537] disabled:text-[#9aa0a6] disabled:cursor-not-allowed"
                    >
                        {busy ? "Asking..." : "Ask"}
                    </button>
                </div>
            </form>
        </div>
    );
}
