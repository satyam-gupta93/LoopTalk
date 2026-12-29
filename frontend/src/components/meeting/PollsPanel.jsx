import React from "react";
import { ArrowLeft, ChartColumn, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import ActivePoll from "./ActivePoll";
import {
    MAX_OPTION_LENGTH,
    MAX_OPTIONS,
    MAX_QUESTION_LENGTH,
    MIN_OPTIONS,
    duplicateOptionKeys,
    emptyPollForm,
    newOption,
    pollProblem,
    pollToForm,
} from "../../utils/polls";

const ICON_BUTTON_CLASS =
    "p-2 shrink-0 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const PRIMARY_BUTTON_CLASS =
    "w-full flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#a8c7fa] hover:bg-[#8ab4f8] text-sm font-medium text-[#062e6f] transition cursor-pointer disabled:bg-[#333537] disabled:text-[#9aa0a6] disabled:cursor-not-allowed";
const FIELD_CLASS =
    "w-full px-3 py-2.5 rounded-lg bg-[#282a2c] border text-sm text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none";
const TYPE_OPTIONS = [
    { id: "single", label: "Single choice" },
    { id: "multiple", label: "Multiple choice" },
];

function DraftCard({ poll, busy, canLaunch, onLaunch, onEdit, onDelete }) {
    return (
        <li className="rounded-2xl bg-[#282a2c] p-4">
            <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 pt-1 text-sm font-medium text-[#e3e3e3] [overflow-wrap:anywhere]">{poll.question}</p>
                <div className="flex shrink-0 -mt-1 -mr-2">
                    <button type="button" onClick={onEdit} disabled={busy} aria-label={`Edit "${poll.question}"`} title="Edit" className={ICON_BUTTON_CLASS}>
                        <Pencil className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={onDelete} disabled={busy} aria-label={`Delete "${poll.question}"`} title="Delete" className={ICON_BUTTON_CLASS}>
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            </div>
            <ul className="mt-2 space-y-1 list-disc pl-4 text-xs text-[#c4c7c5]">
                {poll.options.map((option) => (
                    <li key={option.id} className="[overflow-wrap:anywhere]">{option.text}</li>
                ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-xs text-[#9aa0a6]">
                    {poll.type === "multiple" ? "Multiple choice" : "Single choice"}
                    {poll.anonymous && " · Anonymous"}
                </p>
                <button
                    type="button"
                    onClick={onLaunch}
                    disabled={busy || !canLaunch}
                    title={canLaunch ? "Open this poll for everyone" : "Only one poll can be active at a time"}
                    className="flex items-center gap-1.5 px-3 py-1.5 shrink-0 rounded-full bg-[#a8c7fa]/15 hover:bg-[#a8c7fa]/25 text-xs font-medium text-[#a8c7fa] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                    <Play className="w-3.5 h-3.5" />
                    Launch
                </button>
            </div>
        </li>
    );
}

function PollForm({ form, busy, onChange, onSave }) {
    const problem = pollProblem(form);
    const duplicates = duplicateOptionKeys(form.options);
    const setOptions = (options) => onChange({ ...form, options });

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                onSave();
            }}
            className="space-y-5"
        >
            <div>
                <label htmlFor="poll-question" className="flex justify-between mb-2 text-xs font-medium text-[#a8c7fa]">
                    Question
                    <span className="font-normal text-[#9aa0a6] tabular-nums">{form.question.length}/{MAX_QUESTION_LENGTH}</span>
                </label>
                <textarea
                    id="poll-question"
                    rows={3}
                    autoFocus
                    value={form.question}
                    maxLength={MAX_QUESTION_LENGTH}
                    onChange={(e) => onChange({ ...form, question: e.target.value })}
                    placeholder="Ask the meeting a question"
                    className={`${FIELD_CLASS} border-[#444746] focus:border-[#a8c7fa] resize-none`}
                />
            </div>

            <fieldset className="space-y-2">
                <legend className="mb-2 text-xs font-medium text-[#a8c7fa]">Options</legend>
                {form.options.map(({ key, text }, index) => {
                    const isDuplicate = duplicates.has(key);
                    return (
                        <div key={key}>
                            <div className="flex items-center gap-1">
                                <input
                                    type="text"
                                    value={text}
                                    maxLength={MAX_OPTION_LENGTH}
                                    onChange={(e) =>
                                        setOptions(form.options.map((option) => (option.key === key ? { key, text: e.target.value } : option)))
                                    }
                                    placeholder={`Option ${index + 1}`}
                                    aria-label={`Option ${index + 1}`}
                                    aria-invalid={isDuplicate}
                                    className={`${FIELD_CLASS} ${isDuplicate ? "border-[#f28b82]" : "border-[#444746] focus:border-[#a8c7fa]"}`}
                                />
                                {form.options.length > MIN_OPTIONS && (
                                    <button
                                        type="button"
                                        onClick={() => setOptions(form.options.filter((option) => option.key !== key))}
                                        aria-label={`Remove option ${index + 1}`}
                                        title="Remove option"
                                        className={ICON_BUTTON_CLASS}
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                            {isDuplicate && <p className="mt-1 text-xs text-[#f28b82]">This option is already in the list.</p>}
                        </div>
                    );
                })}
                {form.options.length < MAX_OPTIONS && (
                    <button
                        type="button"
                        onClick={() => setOptions([...form.options, newOption()])}
                        className="flex items-center gap-2 px-3 py-2 -ml-1 rounded-full text-sm font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer"
                    >
                        <Plus className="w-4 h-4" />
                        Add option
                    </button>
                )}
            </fieldset>

            <div role="radiogroup" aria-label="Answers allowed" className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#131314]">
                {TYPE_OPTIONS.map(({ id, label }) => (
                    <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={form.type === id}
                        onClick={() => onChange({ ...form, type: id })}
                        className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            form.type === id ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#c4c7c5] hover:text-white hover:bg-[#282a2c]"
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <button
                type="button"
                role="switch"
                aria-checked={form.anonymous}
                onClick={() => onChange({ ...form, anonymous: !form.anonymous })}
                className="w-full flex items-start justify-between gap-3 text-left cursor-pointer"
            >
                <span className="min-w-0">
                    <span className="block text-sm font-medium text-[#e3e3e3]">Anonymous</span>
                    <span className="block mt-0.5 text-xs text-[#9aa0a6]">Nobody, including you, can see who chose what.</span>
                </span>
                <span className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${form.anonymous ? "bg-[#a8c7fa]" : "bg-[#444746]"}`}>
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full transition ${form.anonymous ? "left-4 bg-[#062e6f]" : "left-0.5 bg-white"}`} />
                </span>
            </button>

            <div>
                <button type="submit" disabled={Boolean(problem) || busy} className={PRIMARY_BUTTON_CLASS}>
                    {busy ? "Saving..." : form.pollId ? "Save changes" : "Create poll"}
                </button>
                <p className="mt-2 text-center text-xs text-[#9aa0a6]">
                    {problem || "Saved as a draft. Only hosts can see it."}
                </p>
            </div>
        </form>
    );
}

// Task 20.1 — Right side panel where host and co-hosts write polls and keep drafts for this meeting.
// Task 20.2 — Everyone votes on the active poll here; drafts stay visible to host and co-hosts only.
export default function PollsPanel({
    canManage,
    polls,
    activePoll,
    votedOptionIds,
    results,
    form,
    hasUnfinishedForm,
    busy,
    error,
    onChangeForm,
    onResumeForm,
    onSave,
    onDelete,
    onLaunch,
    onVote,
    onShareResults,
    onEnd,
    onBack,
    onClose,
}) {
    const drafts = polls.filter((poll) => poll.status === "draft");
    const canLaunch = activePoll?.status !== "active";

    return (
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <div className="flex items-center gap-1 min-w-0">
                    {(form || onBack) && (
                        <button
                            type="button"
                            onClick={() => (form ? onChangeForm(null) : onBack())}
                            disabled={busy}
                            aria-label={form ? "Back to polls" : "Back to meeting tools"}
                            title="Back"
                            className={`${ICON_BUTTON_CLASS} -ml-2`}
                        >
                            <ArrowLeft className="w-5 h-5" />
                        </button>
                    )}
                    <h2 className="text-lg font-medium text-[#e3e3e3] truncate">
                        {!form ? "Polls" : form.pollId ? "Edit poll" : "New poll"}
                    </h2>
                </div>
                <button type="button" onClick={onClose} aria-label="Close polls" className={ICON_BUTTON_CLASS}>
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5 text-left">
                {error && (
                    <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-[#f28b82]/10 text-xs text-[#f28b82]">{error}</p>
                )}
                {form ? (
                    <PollForm form={form} busy={busy} onChange={onChangeForm} onSave={onSave} />
                ) : (
                    <div className="space-y-5">
                        {activePoll && (
                            <ActivePoll
                                key={activePoll.id}
                                poll={activePoll}
                                votedOptionIds={votedOptionIds}
                                busy={busy}
                                onVote={onVote}
                                results={results}
                                canManage={canManage}
                                onShareResults={onShareResults}
                                onEnd={onEnd}
                            />
                        )}
                        {canManage && (
                            <button
                                type="button"
                                onClick={() => (hasUnfinishedForm ? onResumeForm() : onChangeForm(emptyPollForm()))}
                                className={PRIMARY_BUTTON_CLASS}
                            >
                                {hasUnfinishedForm ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                                {hasUnfinishedForm ? "Continue your poll" : "New poll"}
                            </button>
                        )}
                        {canManage && drafts.length > 0 && (
                            <section>
                                <h3 className="mb-2 text-xs font-medium text-[#9aa0a6]">Drafts ({drafts.length})</h3>
                                {!canLaunch && (
                                    <p className="mb-2 text-xs text-[#c4c7c5]">End the active poll to launch another.</p>
                                )}
                                <ul className="space-y-3">
                                    {drafts.map((poll) => (
                                        <DraftCard
                                            key={poll.id}
                                            poll={poll}
                                            busy={busy}
                                            canLaunch={canLaunch}
                                            onLaunch={() => onLaunch(poll)}
                                            onEdit={() => onChangeForm(pollToForm(poll))}
                                            onDelete={() => onDelete(poll)}
                                        />
                                    ))}
                                </ul>
                            </section>
                        )}
                        {!activePoll && !(canManage && drafts.length > 0) && (
                            <div className="pt-8 flex flex-col items-center text-center text-[#9aa0a6]">
                                <ChartColumn className="w-10 h-10 mb-3 opacity-60" />
                                <p className="text-sm">No polls yet</p>
                                <p className="mt-1 text-xs">
                                    {canManage
                                        ? "Polls you create are saved here for this meeting."
                                        : "When the host starts a poll, you can vote here."}
                                </p>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
