import React, { useContext, useEffect, useState } from "react";
import { Download, NotebookPen, Square, SquareCheck, X } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";
import { downloadNotes } from "../utils/notesMarkdown";

const formatDateTime = (dateString) =>
  new Date(dateString).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

// Task 23.3 — Host-only notes and agenda of a finished meeting. One that was restarted has a card for each session.
export default function NotesHistoryModal({ meetingCode, onClose }) {
  const { getMeetingNotes } = useContext(AuthContext);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const sessions = data?.sessions || [];

  useEffect(() => {
    if (!meetingCode) return;
    let active = true;
    setLoading(true);
    setError("");
    setData(null);

    getMeetingNotes(meetingCode)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (err?.sessionEnded || !active) return;
        setError(err?.response?.data?.message || "Could not load notes right now. Please try again.");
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
      aria-labelledby="notes-history-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-800">
          <div className="min-w-0">
            <h2 id="notes-history-title" className="text-lg font-bold text-white flex items-center gap-2">
              <NotebookPen className="w-5 h-5 text-emerald-500 shrink-0" />
              <span className="truncate">Notes{data?.meeting?.title ? ` — ${data.meeting.title}` : ""}</span>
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

          {!loading && !error && sessions.length === 0 && (
            <p className="text-center text-sm text-slate-400 py-12">
              No saved notes. Notes and the agenda are saved when the meeting ends.
            </p>
          )}

          {!loading && !error && sessions.length > 0 && (
            <ul className="space-y-4">
              {sessions.map((session) => (
                <li key={session.id} className="rounded-xl bg-slate-950/70 border border-slate-800 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-400">Ended {formatDateTime(session.endedAt)}</p>
                    <button
                      type="button"
                      onClick={() => downloadNotes(data.meeting, session)}
                      aria-label={`Download the notes from ${formatDateTime(session.endedAt)}`}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>

                  {session.agenda.length > 0 && (
                    <>
                      <h3 className="mt-3 text-sm font-semibold text-white">Agenda</h3>
                      <ul className="mt-2 space-y-1.5">
                        {session.agenda.map((item, index) => (
                          <li key={index} className="flex items-start gap-2 text-sm">
                            {item.done ? (
                              <SquareCheck aria-label="Done" className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
                            ) : (
                              <Square aria-label="Not done" className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />
                            )}
                            <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${item.done ? "line-through text-slate-400" : "text-slate-200"}`}>
                              {item.text}
                            </span>
                            {item.minutes && <span className="shrink-0 text-xs leading-5 text-slate-400">{item.minutes} min</span>}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  {session.text.trim() && (
                    <>
                      <h3 className="mt-4 text-sm font-semibold text-white">Notes</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {session.text}
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
