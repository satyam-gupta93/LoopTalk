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
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50">
                <div className="flex items-center justify-between px-5 py-4">
                    <h2 className="text-lg font-medium text-[#e3e3e3]">
                        In-call messages
                    </h2>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onToggleSystemMessages}
                            className="px-2.5 py-1 rounded-full bg-[#282a2c] hover:bg-[#333537] text-[11px] font-medium text-[#c4c7c5] transition cursor-pointer"
                        >
                            {showSystemMessages ? "Hide system" : "Show system"}
                        </button>
                        <button
                            onClick={onClose}
                            aria-label="Close chat"
                            className="p-2 hover:bg-[#333537] rounded-full transition cursor-pointer"
                        >
                            <X className="w-5 h-5 text-[#c4c7c5]" />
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
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#282a2c] text-[11px] text-[#9aa0a6]">
                                            <span>{item.data}</span>
                                            <span className="text-[10px] text-[#8e918f]">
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
                            className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[#a8c7fa] hover:bg-[#8ab4f8] text-[#062e6f] text-xs font-semibold shadow-lg transition cursor-pointer"
                        >
                            New messages
                        </button>
                    )}
                </div>

                <div className="px-4 pb-4 pt-2 space-y-1.5">
                    {chatError && (
                        <p role="alert" className="text-xs text-red-400 px-2">
                            {chatError}
                        </p>
                    )}
                    <div className="flex items-center gap-2 rounded-full bg-[#282a2c] border border-white/10 pl-4 pr-1.5 py-1.5 focus-within:border-[#a8c7fa]/60 transition">
                        <input
                            type="text"
                            value={message}
                            onChange={(e) => onMessageChange(e.target.value)}
                            placeholder={canChat ? "Send a message" : "The host has disabled chat."}
                            disabled={!canChat || sendingChat}
                            className="flex-1 bg-transparent text-sm text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                            onKeyDown={(e) => e.key === "Enter" && onSend()}
                        />
                        <button
                            type="button"
                            onClick={onSend}
                            disabled={!canChat || sendingChat || !trimmedLength || overLimit}
                            aria-label="Send message"
                            className="p-2 rounded-full text-[#a8c7fa] hover:bg-[#333537] transition disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                        >
                            <Send className="w-4 h-4" />
                        </button>
                    </div>
                    {canChat && trimmedLength > 0 && (
                        <div className="flex items-center justify-between text-[11px] px-2">
                            <span className={overLimit ? "text-red-400" : "text-[#9aa0a6]"}>
                                {overLimit ? `Over limit by ${trimmedLength - MAX_CHAT_LENGTH}` : ""}
                            </span>
                            <span
                                className={
                                    overLimit
                                        ? "text-red-400 font-semibold"
                                        : trimmedLength >= 900
                                            ? "text-amber-400 font-medium"
                                            : "text-[#9aa0a6]"
                                }
                            >
                                {trimmedLength} / {MAX_CHAT_LENGTH}
                            </span>
                        </div>
                    )}
                </div>
        </div>
    );
}
