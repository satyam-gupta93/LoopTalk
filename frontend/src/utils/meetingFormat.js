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

// Task 22.1 — "4:05", or "1:04:05" from an hour up.
export const formatTimeLeft = (totalSeconds) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = String(totalSeconds % 60).padStart(2, "0");
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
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

// Subtle Meet-style radial gradient tints for camera-off tiles, picked deterministically per participant.
const TILE_TINTS = [
    { bg: "radial-gradient(circle at 50% 45%, #476085 0%, #24344d 100%)", avatar: "#3b5275" },
    { bg: "radial-gradient(circle at 50% 45%, #552899 0%, #341663 100%)", avatar: "#6b38b8" },
    { bg: "radial-gradient(circle at 50% 45%, #73603e 0%, #473b24 100%)", avatar: "#8c754d" },
    { bg: "radial-gradient(circle at 50% 45%, #2d6a6a 0%, #193e3e 100%)", avatar: "#398282" },
    { bg: "radial-gradient(circle at 50% 45%, #7a3e54 0%, #4a2231 100%)", avatar: "#944d67" },
    { bg: "radial-gradient(circle at 50% 45%, #3d5c3a 0%, #233821 100%)", avatar: "#4e754a" },
];

export const tileTintOf = (seed) => {
    const str = String(seed || "participant");
    let hash = 0;
    for (let i = 0; i < str.length; i += 1) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return TILE_TINTS[hash % TILE_TINTS.length];
};
