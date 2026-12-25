import React from "react";
import { MessageSquare, Send, X } from "lucide-react";
import { formatChatTime, MAX_CHAT_LENGTH } from "../../utils/meetingFormat";

const CHAT_URL_RE = /(https?:\/\/[^\s]+)/gi;

// Task 13.5 — Messages render as plain text; only http(s) links become anchors.
const renderChatTextWithLinks = (text) => {
    const parts = String(text || "").split(CHAT_URL_RE);
    return parts.map((part, idx) => {
        if (/^https?:\/\//i.test(part)) {
            return (
                <a
                    key={idx}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-emerald-300 hover:text-emerald-200 break-all"
                >
                    {part}
                </a>
            );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
};

function ChatMessage({ item, isOwn, onRetry }) {
    return (
        <div className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}>
            <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2.5 border ${
                    isOwn
                        ? "bg-emerald-600/20 border-emerald-500/40"
                        : "bg-slate-800 border-slate-700"
                }`}
            >
                <div className="flex items-center justify-between gap-3 mb-1">
                    <p className={`font-semibold text-xs truncate ${isOwn ? "text-emerald-300" : "text-emerald-400"}`}>
                        {isOwn ? `${item.sender} (You)` : item.sender}
                    </p>
                    <span className="text-[10px] text-slate-400 shrink-0">
                        {formatChatTime(item.sentAt)}
                    </span>
                </div>
                <p className="text-slate-100 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {renderChatTextWithLinks(item.data)}
                </p>
                {isOwn && item.deliveryStatus === "pending" && (
                    <p className="mt-1 text-[10px] text-slate-400 text-right">
                        Sending...
                    </p>
                )}
                {isOwn && item.deliveryStatus === "failed" && (
                    <div className="mt-1 flex justify-end">
                        <button
                            type="button"
                            onClick={() => onRetry(item.id)}
                            className="text-[11px] font-semibold text-red-400 hover:text-red-300 underline cursor-pointer"
                        >
                            Failed – Retry
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

// Feature 13 — In-meeting chat panel. Scroll state lives in the parent so incoming messages can update it.
export default function ChatPanel({
    messages,
    selfId,
    showSystemMessages,
    onToggleSystemMessages,
    onClose,
    scrollRef,
    onScroll,
    showNewMessagesButton,
    onScrollToBottom,
    chatError,
    message,
    onMessageChange,
    canChat,
    sendingChat,
    onSend,
    onRetry,
}) {
    const visibleMessages = showSystemMessages ? messages : messages.filter((m) => !m.isSystem);
    const trimmedLength = message.trim().length;
    const overLimit = trimmedLength > MAX_CHAT_LENGTH;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md h-[600px] flex flex-col">
                <div className="flex items-center justify-between p-4 border-b border-slate-800">
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <MessageSquare className="w-5 h-5 text-emerald-500" />
                        Chat
                    </h2>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onToggleSystemMessages}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-300 transition cursor-pointer"
                        >
                            {showSystemMessages ? "Hide system" : "Show system"}
                        </button>
                        <button
                            onClick={onClose}
                            className="p-2 hover:bg-slate-800 rounded-lg transition"
                        >
                            <X className="w-5 h-5 text-slate-400" />
                        </button>
                    </div>
                </div>

                <div className="relative flex-1 min-h-0 flex flex-col">
                    <div
                        ref={scrollRef}
                        onScroll={onScroll}
                        className="flex-1 overflow-y-auto p-4 space-y-3"
                    >
                        {visibleMessages.length !== 0 ? (
                            visibleMessages.map((item, index) =>
                                item.isSystem ? (
                                    <div key={`sys-${index}`} className="flex justify-center">
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/70 border border-slate-700/70 text-[11px] text-slate-400">
                                            <span>{item.data}</span>
                                            <span className="text-[10px] text-slate-500">
                                                {formatChatTime(item.sentAt)}
                                            </span>
                                        </span>
                                    </div>
                                ) : (
                                    <ChatMessage
                                        key={index}
                                        item={item}
                                        isOwn={item.socketIdSender === selfId}
                                        onRetry={onRetry}
                                    />
                                )
                            )
                        ) : (
                            <div className="flex flex-col items-center justify-center h-full text-slate-500">
                                <MessageSquare className="w-12 h-12 mb-2 opacity-50" />
                                <p>No messages yet</p>
                            </div>
                        )}
                    </div>
                    {showNewMessagesButton && (
                        <button
                            type="button"
                            onClick={onScrollToBottom}
                            className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg transition cursor-pointer"
                        >
                            New messages
                        </button>
                    )}
                </div>

                <div className="p-4 border-t border-slate-800 space-y-2">
                    {chatError && (
                        <p role="alert" className="text-xs text-red-400">
                            {chatError}
                        </p>
                    )}
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={message}
                            onChange={(e) => onMessageChange(e.target.value)}
                            placeholder={canChat ? "Type your message..." : "The host has disabled chat."}
                            disabled={!canChat || sendingChat}
                            className="flex-1 px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition disabled:opacity-60 disabled:cursor-not-allowed"
                            onKeyDown={(e) => e.key === "Enter" && onSend()}
                        />
                        <button
                            type="button"
                            onClick={onSend}
                            disabled={!canChat || sendingChat || !trimmedLength || overLimit}
                            aria-label="Send message"
                            className="px-4 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                            <Send className="w-5 h-5" />
                        </button>
                    </div>
                    {canChat && (
                        <div className="flex items-center justify-between text-[11px]">
                            <span className={overLimit ? "text-red-400" : "text-slate-500"}>
                                {overLimit ? `Over limit by ${trimmedLength - MAX_CHAT_LENGTH}` : ""}
                            </span>
                            <span
                                className={
                                    overLimit
                                        ? "text-red-400 font-semibold"
                                        : trimmedLength >= 900
                                            ? "text-amber-400 font-medium"
                                            : "text-slate-400"
                                }
                            >
                                {trimmedLength} / {MAX_CHAT_LENGTH}
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
