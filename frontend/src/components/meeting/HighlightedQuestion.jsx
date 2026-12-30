import React from "react";
import { CircleQuestionMark, X } from "lucide-react";
import { askerName } from "../../utils/questions";

// Task 21.3 — The question the host is pointing everyone at, shown above the video.
export default function HighlightedQuestion({ question, canManage, panelOpen, onClear }) {
    return (
        <div className={`shrink-0 px-3 sm:px-4 pt-1 pb-2 transition-[padding] duration-200 ${panelOpen ? "lg:pr-[26rem]" : ""}`}>
            <div
                role="status"
                className="mx-auto max-w-3xl flex items-start gap-3 px-4 py-3 rounded-2xl bg-[#1f1f1f] border border-[#a8c7fa]/40 text-left"
            >
                <CircleQuestionMark className="w-5 h-5 mt-0.5 shrink-0 text-[#a8c7fa]" />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-[#9aa0a6]">{question.anonymous ? "Anonymous question" : `Question from ${askerName(question)}`}</p>
                    <p className="mt-0.5 max-h-24 overflow-y-auto text-sm sm:text-base text-[#e3e3e3] [overflow-wrap:anywhere]">
                        {question.text}
                    </p>
                </div>
                {canManage && (
                    <button
                        type="button"
                        onClick={onClear}
                        aria-label="Remove highlight"
                        title="Remove highlight"
                        className="-mr-1.5 p-1.5 shrink-0 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                )}
            </div>
        </div>
    );
}
