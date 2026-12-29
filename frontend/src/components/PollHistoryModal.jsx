import React, { useContext, useEffect, useState } from "react";
import { ChartColumn, Download, X } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";
import { downloadPollsExcel } from "../utils/pollsExcel";
import PollResults from "./meeting/PollResults";

const formatDateTime = (dateString) =>
  new Date(dateString).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

// Task 20.4 — Host-only results of a meeting's finished polls, with an Excel download.
export default function PollHistoryModal({ meetingCode, onClose }) {
  const { getMeetingPolls } = useContext(AuthContext);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const polls = data?.polls || [];

  useEffect(() => {
    if (!meetingCode) return;
    let active = true;
    setLoading(true);
    setError("");
    setData(null);

    getMeetingPolls(meetingCode)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (err?.sessionEnded || !active) return;
        setError(err?.response?.data?.message || "Could not load polls right now. Please try again.");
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
      aria-labelledby="poll-history-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-800">
          <div className="min-w-0">
            <h2 id="poll-history-title" className="text-lg font-bold text-white flex items-center gap-2">
              <ChartColumn className="w-5 h-5 text-emerald-500 shrink-0" />
              <span className="truncate">Polls{data?.meeting?.title ? ` — ${data.meeting.title}` : ""}</span>
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">{meetingCode}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {polls.length > 0 && (
              <button
                type="button"
                onClick={() => downloadPollsExcel(meetingCode, polls)}
                aria-label="Download Excel"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Download</span> Excel
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 hover:bg-slate-800 rounded-lg transition cursor-pointer"
            >
              <X className="w-5 h-5 text-slate-400" />
            </button>
          </div>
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

          {!loading && !error && polls.length === 0 && (
            <p className="text-center text-sm text-slate-400 py-12">No finished polls in this meeting.</p>
          )}

          {!loading && !error && polls.length > 0 && (
            <ul className="space-y-4">
              {polls.map((poll) => (
                <li key={poll.id} className="rounded-xl bg-slate-950/70 border border-slate-800 p-4">
                  <h3 className="font-semibold text-white [overflow-wrap:anywhere]">{poll.question}</h3>
                  <p className="mt-1 mb-4 text-xs text-slate-400">
                    {poll.type === "multiple" ? "Multiple choice" : "Single choice"}
                    {poll.anonymous && " · Anonymous"}
                    {poll.endedAt && ` · Ended ${formatDateTime(poll.endedAt)}`}
                  </p>
                  <PollResults poll={poll} results={poll.results} showHostDetails />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
