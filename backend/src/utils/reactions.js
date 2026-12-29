// Task 19.1 — Reactions the server relays. The quick bar still sends these ids.
const LEGACY_REACTIONS = new Set(["thumbs-up", "heart", "laugh", "wow", "clap", "celebrate"]);

// A single emoji, including sequences such as ❤️ and 👍🏽. Anything else is ignored.
const ONE_EMOJI = /^\p{RGI_Emoji}$/v;

export const isAllowedReaction = (value) =>
    typeof value === "string" && value.length <= 32 && (LEGACY_REACTIONS.has(value) || ONE_EMOJI.test(value));
