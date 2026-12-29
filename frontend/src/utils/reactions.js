// Task 19.1 — The quick bar. Older ids are still understood if a tab sends them.
export const REACTIONS = [
    { id: "❤️", emoji: "❤️", label: "Heart" },
    { id: "👍", emoji: "👍", label: "Thumbs up" },
    { id: "🎉", emoji: "🎉", label: "Celebrate" },
    { id: "👏", emoji: "👏", label: "Clap" },
    { id: "😂", emoji: "😂", label: "Laugh" },
    { id: "😮", emoji: "😮", label: "Wow" },
    { id: "😢", emoji: "😢", label: "Sad" },
    { id: "👎", emoji: "👎", label: "Thumbs down" },
];

const LEGACY_EMOJI = new Map([
    ["thumbs-up", "👍"],
    ["heart", "❤️"],
    ["laugh", "😂"],
    ["wow", "😮"],
    ["clap", "👏"],
    ["celebrate", "🎉"],
]);

const ONE_EMOJI = /^\p{RGI_Emoji}$/v;

// The emoji to draw, or null when the value is not a reaction this app sends.
export const emojiOf = (reaction) => {
    if (typeof reaction !== "string") return null;
    if (LEGACY_EMOJI.has(reaction)) return LEGACY_EMOJI.get(reaction);
    return reaction.length <= 32 && ONE_EMOJI.test(reaction) ? reaction : null;
};

const RECENT_KEY = "looptalk_recent_reactions";
const RECENT_LIMIT = 24;

export const loadRecentReactions = () => {
    try {
        const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
        return Array.isArray(saved) ? saved.filter((emoji) => emojiOf(emoji)).slice(0, RECENT_LIMIT) : [];
    } catch {
        return [];
    }
};

export const rememberReaction = (emoji) => {
    const next = [emoji, ...loadRecentReactions().filter((item) => item !== emoji)].slice(0, RECENT_LIMIT);
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        // Private mode can refuse storage; the picker still works without recents.
    }
    return next;
};

// Task 19.2 — Up to this many reactions arriving together float separately; more are grouped.
const MAX_SEPARATE = 4;

const groupBy = (items, keyOf) => {
    const groups = new Map();
    for (const item of items) {
        const key = keyOf(item);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    }
    return [...groups.values()];
};

const namesLabel = (group) => {
    const names = [...new Map(group.map(({ socketId, name }) => [socketId, name])).values()];
    return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
};

// Turns reactions that arrived together ({ socketId, emoji, name }) into what to draw. A big burst becomes
// one floating emoji with a count: per emoji on the screen, and per person and emoji on the tiles.
export const buildBurst = (batch) => {
    const separate = batch.length <= MAX_SEPARATE;
    const screenGroups = separate ? batch.map((item) => [item]) : groupBy(batch, (r) => r.emoji);
    const tileGroups = separate ? batch.map((item) => [item]) : groupBy(batch, (r) => `${r.socketId}:${r.emoji}`);
    return {
        screen: screenGroups.map((group) => ({ emoji: group[0].emoji, name: namesLabel(group), count: group.length })),
        tiles: tileGroups.map((group) => ({ emoji: group[0].emoji, socketId: group[0].socketId, count: group.length })),
    };
};
