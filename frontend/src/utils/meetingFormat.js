export const MAX_CHAT_LENGTH = 1000;
export const MAX_CHAT_HISTORY = 200;

const IMPERSONATION_LABEL_RE = /\(\s*(host|co[-\s]?host|admin|moderator)\s*\)/i;

export const validateDisplayName = (rawName, isGuest = false) => {
    const trimmed = String(rawName || "").trim();
    if (!trimmed) return "Display name is required.";
    if (trimmed.length < 2 || trimmed.length > 30) {
        return "Display name must be between 2 and 30 characters.";
    }
    if (isGuest && IMPERSONATION_LABEL_RE.test(trimmed)) {
        return "Display name cannot include role labels like (Host).";
    }
    return "";
};

export const formatWaitDuration = (joinedAt, nowMs) => {
    const secs = Math.max(0, Math.floor((nowMs - (joinedAt || nowMs)) / 1000));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${String(rem).padStart(2, "0")}`;
};

export const formatChatTime = (ts) => {
    try {
        return new Date(ts || Date.now()).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
        });
    } catch {
        return "";
    }
};

export const initialsOf = (name) => {
    const cleaned = String(name || "?")
        .replace(/\([^)]*\)/g, " ")
        .trim();
    const parts = (cleaned || String(name || "?").trim()).split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};
