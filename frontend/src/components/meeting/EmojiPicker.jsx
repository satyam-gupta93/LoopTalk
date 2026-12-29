import React, { useMemo, useRef, useState } from "react";
import {
    Car,
    Clock,
    Coffee,
    Flag,
    Hash,
    Leaf,
    Lightbulb,
    Search,
    Smile,
    Trophy,
    User,
} from "lucide-react";
import { ALL_EMOJIS, EMOJI_CATEGORIES } from "../../utils/emojiCatalog";
import { loadRecentReactions, rememberReaction } from "../../utils/reactions";

const CATEGORY_ICONS = {
    smileys: Smile,
    people: User,
    nature: Leaf,
    food: Coffee,
    activity: Trophy,
    travel: Car,
    objects: Lightbulb,
    symbols: Hash,
    flags: Flag,
};

function EmojiButton({ emoji, label, onPick }) {
    return (
        <button
            type="button"
            onClick={() => onPick(emoji)}
            aria-label={label || emoji}
            title={label || emoji}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[22px] leading-none hover:bg-[#333537] transition cursor-pointer"
        >
            {emoji}
        </button>
    );
}

// Meet-style emoji board: search, category jumps, recently used, then every category.
export default function EmojiPicker({ onPick }) {
    const [query, setQuery] = useState("");
    const [recent, setRecent] = useState(loadRecentReactions);
    const [active, setActive] = useState("recent");
    const scrollerRef = useRef(null);
    const sectionRefs = useRef({});

    const needle = query.trim().toLowerCase();
    const matches = useMemo(
        () => (needle ? ALL_EMOJIS.filter(({ emoji, words }) => emoji === needle || words.includes(needle)) : null),
        [needle]
    );

    const pick = (emoji) => {
        setRecent(rememberReaction(emoji));
        onPick(emoji);
    };

    const jumpTo = (id) => {
        setActive(id);
        sectionRefs.current[id]?.scrollIntoView({ block: "start" });
    };

    return (
        <div className="w-[min(22.5rem,calc(100vw-1.5rem))] max-h-[min(26rem,calc(100vh-8rem))] flex flex-col rounded-3xl bg-[#1f1f1f] border border-[#333537] shadow-2xl overflow-hidden">
            <div className="px-3 pt-3">
                <label className="flex items-center gap-2 px-3 h-10 rounded-full bg-[#282a2c] text-[#9aa0a6]">
                    <Search className="w-4 h-4 shrink-0" />
                    <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search"
                        aria-label="Search emoji"
                        className="w-full bg-transparent text-sm text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none"
                    />
                </label>
                {!matches && (
                    <div className="mt-2 flex items-center justify-between gap-0.5 px-1 overflow-x-auto">
                        <button
                            type="button"
                            onClick={() => jumpTo("recent")}
                            aria-label="Recently used"
                            title="Recently used"
                            className={`p-1.5 rounded-full transition cursor-pointer ${active === "recent" ? "text-[#a8c7fa]" : "text-[#9aa0a6] hover:text-white"}`}
                        >
                            <Clock className="w-4 h-4" />
                        </button>
                        {EMOJI_CATEGORIES.map(({ id, label, icon }) => {
                            const Icon = CATEGORY_ICONS[icon];
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => jumpTo(id)}
                                    aria-label={label}
                                    title={label}
                                    className={`p-1.5 rounded-full transition cursor-pointer ${active === id ? "text-[#a8c7fa]" : "text-[#9aa0a6] hover:text-white"}`}
                                >
                                    <Icon className="w-4 h-4" />
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            <div ref={scrollerRef} className="mt-1 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
                {matches ? (
                    <section>
                        <h3 className="sticky top-0 py-2 bg-[#1f1f1f] text-[11px] font-medium tracking-wide text-[#9aa0a6]">
                            {matches.length ? "SEARCH RESULTS" : "NO EMOJI FOUND"}
                        </h3>
                        <div className="grid grid-cols-8">
                            {matches.map(({ emoji, words }) => (
                                <EmojiButton key={emoji} emoji={emoji} label={words} onPick={pick} />
                            ))}
                        </div>
                    </section>
                ) : (
                    <>
                        <section ref={(node) => { sectionRefs.current.recent = node; }}>
                            <h3 className="sticky top-0 py-2 bg-[#1f1f1f] text-[11px] font-medium tracking-wide text-[#9aa0a6]">RECENTLY USED</h3>
                            {recent.length === 0 ? (
                                <p className="px-1 pb-2 text-sm text-[#9aa0a6]">You haven't used any emoji yet.</p>
                            ) : (
                                <div className="grid grid-cols-8">
                                    {recent.map((emoji) => (
                                        <EmojiButton key={emoji} emoji={emoji} onPick={pick} />
                                    ))}
                                </div>
                            )}
                        </section>
                        {EMOJI_CATEGORIES.map((category) => (
                            <section key={category.id} ref={(node) => { sectionRefs.current[category.id] = node; }}>
                                <h3 className="sticky top-0 py-2 bg-[#1f1f1f] text-[11px] font-medium tracking-wide uppercase text-[#9aa0a6]">
                                    {category.label}
                                </h3>
                                <div className="grid grid-cols-8">
                                    {category.emojis.map(({ emoji, words }) => (
                                        <EmojiButton key={`${category.id}-${emoji}`} emoji={emoji} label={words} onPick={pick} />
                                    ))}
                                </div>
                            </section>
                        ))}
                    </>
                )}
            </div>
        </div>
    );
}
