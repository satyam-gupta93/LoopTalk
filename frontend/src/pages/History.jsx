import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Brush,
  Calendar,
  ChartColumn,
  Check,
  CircleQuestionMark,
  ClipboardList,
  Clock,
  Copy,
  Home,
  Inbox,
  NotebookPen,
  Search,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import { AuthContext } from "../contexts/AuthContext";
import withAuth from "../utils/withAuth";
import UserMenu from "../components/UserMenu";
import AttendanceModal from "../components/AttendanceModal";
import PollHistoryModal from "../components/PollHistoryModal";
import QuestionHistoryModal from "../components/QuestionHistoryModal";
import NotesHistoryModal from "../components/NotesHistoryModal";
import WhiteboardHistoryModal from "../components/WhiteboardHistoryModal";

const PAGE_SIZE = 10;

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

const formatDateTime = (dateString) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const copyText = async (text) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
};

const STATUS_STYLES = {
  created: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  live: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  ended: "bg-slate-800 text-slate-400 border-slate-700",
};

const ROLE_STYLES = {
  Host: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  "Co-host": "bg-amber-500/15 text-amber-300 border-amber-500/30",
  Participant: "bg-slate-800 text-slate-300 border-slate-700",
};

function History() {
  const { getMeetingHistory, hideMeetingFromHistory } = useContext(AuthContext);
  const [meetings, setMeetings] = useState([]);
  const [filter, setFilter] = useState("all"); // "all" | "hosted"
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [copiedCode, setCopiedCode] = useState(null);
  const [removingCode, setRemovingCode] = useState(null);
  const [attendanceCode, setAttendanceCode] = useState(null);
  const [pollsCode, setPollsCode] = useState(null);
  const [questionsCode, setQuestionsCode] = useState(null);
  const [notesCode, setNotesCode] = useState(null);
  const [whiteboardCode, setWhiteboardCode] = useState(null);
  const navigate = useNavigate();

  // Fetch page 1 immediately whenever filter or search changes.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setPage(1);

    getMeetingHistory({ filter, q: search.trim(), page: 1, limit: PAGE_SIZE })
      .then((data) => {
        if (!active) return;
        setMeetings(data?.meetings || []);
        setHasMore(Boolean(data?.hasMore));
      })
      .catch((err) => {
        if (err?.sessionEnded) return;
        if (active) {
          setError(
            err?.response?.data?.message ||
              "Could not load meeting history. Please try again."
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
  }, [filter, search]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    setError("");
    try {
      const data = await getMeetingHistory({
        filter,
        q: search.trim(),
        page: nextPage,
        limit: PAGE_SIZE,
      });
      setMeetings((prev) => [...prev, ...(data?.meetings || [])]);
      setPage(nextPage);
      setHasMore(Boolean(data?.hasMore));
    } catch (err) {
      if (err?.sessionEnded) return;
      setError(
        err?.response?.data?.message || "Could not load more meetings. Please try again."
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleCopyLink = async (meeting) => {
    try {
      await copyText(meeting.shareUrl);
      setCopiedCode(meeting.code);
      setTimeout(() => {
        setCopiedCode((prev) => (prev === meeting.code ? null : prev));
      }, 2000);
    } catch {
      // Clipboard blocked; ignore silently.
    }
  };

  const handleRemove = async (code) => {
    if (removingCode) return;
    setRemovingCode(code);
    try {
      await hideMeetingFromHistory(code);
      setMeetings((prev) => prev.filter((item) => item.code !== code));
    } catch (err) {
      if (err?.sessionEnded) return;
      setError(
        err?.response?.data?.message || "Could not remove this meeting from your history."
      );
    } finally {
      setRemovingCode(null);
    }
  };

  const isFiltered = filter !== "all" || search.trim().length > 0;

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      {/* Navigation */}
      <nav className="fixed w-full top-0 z-50 bg-slate-950/90 backdrop-blur-sm border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div
              className="flex items-center gap-3 cursor-pointer"
              onClick={() => navigate("/")}
            >
              <img
                src="/logo_2.svg"
                alt="Loop Talk Logo"
                className="h-10 w-auto object-contain"
              />
              <h2 className="text-2xl font-bold text-white">Loop Talk</h2>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate("/home")}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-900 transition cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span className="hidden sm:inline">Back to Home</span>
              </button>
              <UserMenu tone="dark" />
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="pt-24 pb-16 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="mb-6">
            <h1 className="text-4xl font-bold mb-2 text-white">Meeting History</h1>
            <p className="text-slate-400">
              Revisit, rejoin, share, or view attendance, polls, questions, notes, and whiteboards for your meetings
            </p>
          </div>

          {/* Filters & Search (Task 5.9) */}
          <div className="mb-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-1 self-start">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                  filter === "all"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilter("hosted")}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                  filter === "hosted"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Hosted by me
              </button>
            </div>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title or code..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
            >
              {error}
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center py-20">
              <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {!loading && meetings.length === 0 && (
            <div className="text-center py-20">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-slate-900 border border-slate-800 mb-4">
                <Inbox className="w-8 h-8 text-slate-600" />
              </div>
              {isFiltered ? (
                <>
                  <h3 className="text-xl font-semibold text-white mb-2">
                    No matching meetings found
                  </h3>
                  <p className="text-slate-400 mb-6">
                    Try a different search term or switch back to All meetings.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFilter("all");
                      setSearch("");
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-sm font-medium transition cursor-pointer"
                  >
                    Clear filters
                  </button>
                </>
              ) : (
                <>
                  <h3 className="text-xl font-semibold text-white mb-2">
                    No meetings yet. Start your first meeting
                  </h3>
                  <p className="text-slate-400 mb-6">
                    Meetings you host or join will appear here.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate("/home")}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition cursor-pointer"
                  >
                    Start your first meeting <ArrowRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          )}

          {!loading && meetings.length > 0 && (
            <>
              <div className="space-y-4">
                {meetings.map((meeting) => (
                  <div
                    key={meeting.id}
                    className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col gap-4"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-white truncate">
                          {meeting.title}
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-medium border capitalize ${
                            STATUS_STYLES[meeting.status] || STATUS_STYLES.ended
                          }`}
                        >
                          {meeting.status}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            ROLE_STYLES[meeting.role] || ROLE_STYLES.Participant
                          }`}
                        >
                          {meeting.role}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-400">
                        <span className="font-mono text-slate-300">{meeting.code}</span>
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          {formatDateTime(meeting.date)}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          Stayed {formatDuration(meeting.durationSec)}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-slate-500" />
                          {meeting.participantCount === 1
                            ? "1 participant"
                            : `${meeting.participantCount} participants`}
                        </span>
                        {meeting.role !== "Host" && <span>Host: {meeting.hostName}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
                      {meeting.canRejoin && (
                        <button
                          type="button"
                          onClick={() => navigate(`/${meeting.code}`)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition cursor-pointer"
                        >
                          <Video className="w-4 h-4" />
                          Rejoin
                        </button>
                      )}

                      {meeting.role === "Host" && (
                        <>
                          <button
                            type="button"
                            onClick={() => setAttendanceCode(meeting.code)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                          >
                            <ClipboardList className="w-4 h-4" />
                            View attendance
                          </button>
                          <button
                            type="button"
                            onClick={() => setPollsCode(meeting.code)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                          >
                            <ChartColumn className="w-4 h-4" />
                            View polls
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuestionsCode(meeting.code)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                          >
                            <CircleQuestionMark className="w-4 h-4" />
                            View questions
                          </button>
                          <button
                            type="button"
                            onClick={() => setNotesCode(meeting.code)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                          >
                            <NotebookPen className="w-4 h-4" />
                            View notes
                          </button>
                          <button
                            type="button"
                            onClick={() => setWhiteboardCode(meeting.code)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                          >
                            <Brush className="w-4 h-4" />
                            View whiteboard
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyLink(meeting)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                      >
                        {copiedCode === meeting.code ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            Copy link
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemove(meeting.code)}
                        disabled={removingCode === meeting.code}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-red-500/20 border border-slate-700 hover:border-red-500/40 text-slate-300 hover:text-red-300 disabled:opacity-50 text-sm font-medium transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        {removingCode === meeting.code ? "Removing..." : "Remove"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {hasMore && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    disabled={loadingMore}
                    className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm font-semibold text-white disabled:opacity-60 transition cursor-pointer"
                  >
                    {loadingMore ? "Loading..." : "Load more"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <AttendanceModal
        meetingCode={attendanceCode}
        onClose={() => setAttendanceCode(null)}
      />
      <PollHistoryModal meetingCode={pollsCode} onClose={() => setPollsCode(null)} />
      <QuestionHistoryModal meetingCode={questionsCode} onClose={() => setQuestionsCode(null)} />
      <NotesHistoryModal meetingCode={notesCode} onClose={() => setNotesCode(null)} />
      {whiteboardCode && (
        <WhiteboardHistoryModal meetingCode={whiteboardCode} onClose={() => setWhiteboardCode(null)} />
      )}
    </div>
  );
}

export default withAuth(History);
