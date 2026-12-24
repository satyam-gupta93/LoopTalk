import React, { useContext, useEffect, useState } from "react";
import { Users, X } from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";

const formatDuration = (totalSeconds) => {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (sec === 0) return "0m";
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
};

const formatTime = (dateString) => {
  if (!dateString) return "Still inside";
  return new Date(dateString).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

// Task 5.9 — Host-only attendance modal showing attendees, join/leave times, and durations.
export default function AttendanceModal({ meetingCode, onClose }) {
  const { getMeetingAttendance } = useContext(AuthContext);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!meetingCode) return;
    let active = true;
    setLoading(true);
    setError("");
    setData(null);

    getMeetingAttendance(meetingCode)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (err?.sessionEnded) return;
        if (active) {
          setError(
            err?.response?.data?.message ||
              "Could not load attendance right now. Please try again."
          );
        }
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
      aria-labelledby="attendance-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-slate-800">
          <div className="min-w-0">
            <h2
              id="attendance-modal-title"
              className="text-lg font-bold text-white flex items-center gap-2"
            >
              <Users className="w-5 h-5 text-emerald-500 shrink-0" />
              <span className="truncate">
                Attendance{data?.meeting?.title ? ` — ${data.meeting.title}` : ""}
              </span>
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">{meetingCode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 hover:bg-slate-800 rounded-lg transition cursor-pointer"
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
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
            >
              {error}
            </div>
          )}

          {!loading && !error && (data?.attendees || []).length === 0 && (
            <p className="text-center text-sm text-slate-400 py-12">
              No one has joined this meeting yet.
            </p>
          )}

          {!loading && !error && (data?.attendees || []).length > 0 && (
            <div className="space-y-4">
              {data.attendees.map((attendee) => (
                <div
                  key={attendee.id}
                  className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-white truncate">
                        {attendee.displayName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-xs border border-slate-700 bg-slate-800 text-slate-300">
                        {attendee.role}
                      </span>
                    </div>
                    <span className="text-xs font-medium text-emerald-400 shrink-0">
                      Total: {formatDuration(attendee.totalDurationSec)}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {attendee.visits.map((visit, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 bg-slate-900/70 rounded-lg px-3 py-2 border border-slate-800/80"
                      >
                        <span>
                          Joined <strong className="text-slate-200">{formatTime(visit.joinedAt)}</strong>{" "}
                          → Left <strong className="text-slate-200">{formatTime(visit.leftAt)}</strong>
                        </span>
                        <span className="flex items-center gap-2">
                          <span>{visit.leftAt ? formatDuration(visit.durationSec) : "Active"}</span>
                          {visit.leaveReason && (
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 capitalize">
                              {visit.leaveReason}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
