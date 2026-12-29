import React from "react";
import { ChartColumn, ChevronRight, X } from "lucide-react";

// Meet-style Meeting tools panel. Polls live here rather than as their own button on the control bar.
export default function MeetingToolsPanel({ canManage, pollNeedsVote, pollsOpen, onOpenPolls, onClose }) {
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
                <button
                    type="button"
                    onClick={onOpenPolls}
                    aria-pressed={pollsOpen}
                    className="w-full flex items-center gap-4 px-3 py-3 rounded-2xl text-left hover:bg-[#282a2c] transition cursor-pointer"
                >
                    <ChartColumn className="w-5 h-5 shrink-0 text-[#c4c7c5]" />
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-[#e3e3e3]">Polls</span>
                        <span className="block mt-0.5 text-xs text-[#9aa0a6]">
                            {canManage ? "Send polls to the audience" : "Vote when the host starts a poll"}
                        </span>
                    </span>
                    {pollNeedsVote && <span className="shrink-0 text-xs font-medium text-[#a8c7fa]">Vote now</span>}
                    <ChevronRight className="w-4 h-4 shrink-0 text-[#9aa0a6]" />
                </button>
            </div>
        </div>
    );
}
