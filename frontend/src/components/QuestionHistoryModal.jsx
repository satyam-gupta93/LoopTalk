import React, { useContext, useEffect, useState } from "react";
import { CircleQuestionMark, X } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";
import { askerName } from "../utils/questions";

const STATUS = {
  open: { label: "Not answered", className: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  answered: { label: "Answered", className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  dismissed: { label: "Dismissed", className: "bg-slate-800 text-slate-400 border-slate-700" },
};

const formatDateTime = (dateString) =>
  new Date(dateString).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

// Task 21.3 — Host-only list of the questions asked in a meeting.
export default function QuestionHistoryModal({ meetingCode, onClose }) {
  const { getMeetingQuestions } = useContext(AuthContext);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const questions = data?.questions || [];

  useEffect(() => {
    if (!meetingCode) return;
    let active = true;
    setLoading(true);
    setError("");
    setData(null);

    getMeetingQuestions(meetingCode)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (err?.sessionEnded || !active) return;
        setError(err?.response?.data?.message || "Could not load questions right now. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingCode]);

  useEffect(() => {
    if (!meetingCode) return;
    const handleEscape = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [meetingCode, onClose]);

  if (!meetingCode) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="question-history-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-800">
          <div className="min-w-0">
            <h2 id="question-history-title" className="text-lg font-bold text-white flex items-center gap-2">
              <CircleQuestionMark className="w-5 h-5 text-emerald-500 shrink-0" />
              <span className="truncate">Questions{data?.meeting?.title ? ` — ${data.meeting.title}` : ""}</span>
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">{meetingCode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 shrink-0 hover:bg-slate-800 rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loading && (
            <div className="flex items-center justify-center py-12">
              <div className="w-7 h-7 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {!loading && error && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          {!loading && !error && questions.length === 0 && (
            <p className="text-center text-sm text-slate-400 py-12">No questions were asked in this meeting.</p>
          )}

          {!loading && !error && questions.length > 0 && (
            <ul className="space-y-3">
              {questions.map((question) => {
                const status = STATUS[question.status] || STATUS.open;
                return (
                  <li key={question.id} className="rounded-xl bg-slate-950/70 border border-slate-800 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="min-w-0 font-semibold text-white [overflow-wrap:anywhere]">{question.text}</h3>
                      <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-medium border ${status.className}`}>
                        {status.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {askerName(question)} · {formatDateTime(question.askedAt)} · {question.voteCount}{" "}
                      {question.voteCount === 1 ? "vote" : "votes"}
                    </p>
                    {question.voters?.length > 0 && (
                      <p className="mt-2 text-xs text-slate-500 [overflow-wrap:anywhere]">
                        Upvoted by {question.voters.join(", ")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
