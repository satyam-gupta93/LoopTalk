import React from "react";
import { Brush, ChartColumn, ChevronRight, CircleQuestionMark, NotebookPen, Timer, X } from "lucide-react";
import useCountdown from "../../hooks/useCountdown";
import { formatTimeLeft } from "../../utils/meetingFormat";

function ToolRow({ icon, title, description, status, onClick }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full flex items-center gap-4 px-3 py-3 rounded-2xl text-left hover:bg-[#282a2c] transition cursor-pointer"
        >
            {icon}
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-[#e3e3e3]">{title}</span>
                <span className="block mt-0.5 text-xs text-[#9aa0a6]">{description}</span>
            </span>
            {status && <span className="shrink-0 text-xs font-medium text-[#a8c7fa]">{status}</span>}
            <ChevronRight className="w-4 h-4 shrink-0 text-[#9aa0a6]" />
        </button>
    );
}

// Meet-style Meeting tools panel. Tools live here rather than as their own buttons on the control bar.
export default function MeetingToolsPanel({
    canManage,
    pollNeedsVote,
    onOpenPolls,
    questionCount,
    onOpenQuestions,
    timer,
    onOpenTimer,
    canEditNotes,
    onOpenNotes,
    canDraw,
    whiteboardLive,
    onOpenWhiteboard,
    onClose,
}) {
    const { secondsLeft, status: timerStatus } = useCountdown(timer);
    const timerLabels = { running: formatTimeLeft(secondsLeft), paused: "Paused", ended: "Time is up" };
    return (
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <h2 className="text-lg font-medium text-[#e3e3e3]">Meeting tools</h2>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close meeting tools"
                    className="p-2 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
                <ToolRow
                    icon={<ChartColumn className="w-5 h-5 shrink-0 text-[#c4c7c5]" />}
                    title="Polls"
                    description={canManage ? "Send polls to the audience" : "Vote when the host starts a poll"}
                    status={pollNeedsVote && "Vote now"}
                    onClick={onOpenPolls}
                />
                <ToolRow
                    icon={<CircleQuestionMark className="w-5 h-5 shrink-0 text-[#c4c7c5]" />}
                    title="Q&A"
                    description={canManage ? "See what people are asking" : "Ask the host a question"}
                    status={questionCount > 0 && `${questionCount} open`}
                    onClick={onOpenQuestions}
                />
                <ToolRow
                    icon={<Timer className="w-5 h-5 shrink-0 text-[#c4c7c5]" />}
                    title="Timer"
                    description={canManage ? "Set a time limit everyone can see" : "See the time left"}
                    status={timerStatus && <span className="tabular-nums">{timerLabels[timerStatus]}</span>}
                    onClick={onOpenTimer}
                />
                <ToolRow
                    icon={<NotebookPen className="w-5 h-5 shrink-0 text-[#c4c7c5]" />}
                    title="Notes"
                    description={canEditNotes ? "Agenda and notes for everyone" : "See the agenda and notes"}
                    onClick={onOpenNotes}
                />
                <ToolRow
                    icon={<Brush className="w-5 h-5 shrink-0 text-[#c4c7c5]" />}
                    title="Whiteboard"
                    description={canDraw ? "Draw together on one board" : "See what the host is drawing"}
                    status={whiteboardLive && "Live"}
                    onClick={onOpenWhiteboard}
                />
            </div>
        </div>
    );
}
