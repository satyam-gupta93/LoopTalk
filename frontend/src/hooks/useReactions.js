import { useCallback, useEffect, useRef, useState } from "react";
import { buildBurst, emojiOf } from "../utils/reactions";

// Matches the animation length in index.css.
const REACTION_VISIBLE_MS = 4000;
const BURST_WINDOW_MS = 400;

// Task 19.1 — Reactions currently on screen; each one removes itself after about 4 seconds.
// Task 19.2 — The first shows at once; any that follow within the window are drawn together as a burst.
export default function useReactions() {
    const [shown, setShown] = useState({ screen: [], tiles: [] });
    const nextIdRef = useRef(0);
    const pendingRef = useRef([]);
    const windowTimerRef = useRef(null);
    const removalTimersRef = useRef(new Set());

    useEffect(() => {
        const removalTimers = removalTimersRef.current;
        return () => {
            clearTimeout(windowTimerRef.current);
            windowTimerRef.current = null;
            removalTimers.forEach(clearTimeout);
            removalTimers.clear();
        };
    }, []);

    const drawPending = useCallback(() => {
        const burst = buildBurst(pendingRef.current);
        pendingRef.current = [];
        nextIdRef.current += 1;
        const burstId = nextIdRef.current;
        // Two columns, then upwards, so names and counts drawn together never cover each other.
        // Each tile fills its own columns, and the starting side alternates between bursts.
        const place = (items) => {
            const used = {};
            return items.map((item, i) => {
                const area = item.socketId || "screen";
                const slot = used[area] || 0;
                used[area] = slot + 1;
                return {
                    ...item,
                    id: `${burstId}-${i}`,
                    burstId,
                    column: (slot + burstId) % 2,
                    row: Math.floor(slot / 2),
                };
            });
        };
        const screen = place(burst.screen);
        const tiles = place(burst.tiles);
        setShown((prev) => ({ screen: [...prev.screen, ...screen], tiles: [...prev.tiles, ...tiles] }));

        const timer = setTimeout(() => {
            removalTimersRef.current.delete(timer);
            const isOther = (item) => item.burstId !== burstId;
            setShown((prev) => ({ screen: prev.screen.filter(isOther), tiles: prev.tiles.filter(isOther) }));
        }, REACTION_VISIBLE_MS);
        removalTimersRef.current.add(timer);
    }, []);

    const showReaction = useCallback(({ socketId, reaction, name }) => {
        const emoji = emojiOf(reaction);
        if (!emoji || !socketId) return;
        pendingRef.current.push({ socketId, emoji, name });
        if (windowTimerRef.current) return;

        const openWindow = () => {
            drawPending();
            windowTimerRef.current = setTimeout(() => {
                windowTimerRef.current = null;
                if (pendingRef.current.length > 0) openWindow();
            }, BURST_WINDOW_MS);
        };
        openWindow();
    }, [drawPending]);

    return { screenReactions: shown.screen, tileReactions: shown.tiles, showReaction };
}
