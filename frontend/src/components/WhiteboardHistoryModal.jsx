import React, { useContext, useEffect, useRef, useState } from "react";
import { Brush, Download, X } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";
import { downloadBoard, paintBoard } from "../utils/whiteboardImage";
import { loadTextFonts } from "../utils/whiteboardText";

const formatDateTime = (dateString) =>
  new Date(dateString).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function SavedBoard({ board }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    let active = true;
    const { strokes } = board;
    paintBoard(canvasRef.current, strokes, board);
    // Task 24.8 — Again with the font of the text, which may only be loading now.
    loadTextFonts(strokes).then(() => {
      if (active) paintBoard(canvasRef.current, strokes, board);
    });
    return () => {
      active = false;
    };
  }, [board]);
  return <canvas ref={canvasRef} role="img" aria-label="Saved whiteboard" className="block mx-auto max-w-full max-h-[65vh] rounded-lg" />;
}

// Task 24.3 — Host-only whiteboard of a finished meeting. One that was restarted has a board for each session.
export default function WhiteboardHistoryModal({ meetingCode, onClose }) {
  const { getMeetingWhiteboard } = useContext(AuthContext);
  const [sessionId, setSessionId] = useState(null); // null is the newest
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const sessions = data?.sessions || [];
  const board = data?.board;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    getMeetingWhiteboard(meetingCode, sessionId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (err?.sessionEnded || !active) return;
        setError(err?.response?.data?.message || "Could not load the whiteboard right now. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingCode, sessionId]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whiteboard-history-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-800">
          <div className="min-w-0">
            <h2 id="whiteboard-history-title" className="text-lg font-bold text-white flex items-center gap-2">
              <Brush className="w-5 h-5 text-emerald-500 shrink-0" />
              <span className="truncate">Whiteboard{data?.meeting?.title ? ` — ${data.meeting.title}` : ""}</span>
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
          {sessions.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              {sessions.length === 1 ? (
                <p className="text-xs text-slate-400">Ended {formatDateTime(sessions[0].endedAt)}</p>
              ) : (
                <label className="flex items-center gap-2 text-xs text-slate-400">
                  Ended
                  <select
                    value={sessionId || sessions[0].id}
                    onChange={(e) => setSessionId(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    {sessions.map((session) => (
                      <option key={session.id} value={session.id}>
                        {formatDateTime(session.endedAt)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => downloadBoard(board.strokes, meetingCode, new Date(board.endedAt), board)}
                disabled={loading || Boolean(error) || !board}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium disabled:opacity-50 disabled:cursor-default transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
            </div>
          )}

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
              No saved whiteboard. If anyone draws on it, it is saved when the meeting ends.
            </p>
          )}

          {!loading && !error && board && <SavedBoard board={board} />}
        </div>
      </div>
    </div>
  );
}
