import { useCallback, useEffect, useRef, useState } from "react";
import { playHandChime } from "../utils/meetingMedia";

const ALERT_VISIBLE_MS = 8000;
const CHIME_GAP_MS = 3000;

// raisedAt is part of the key so lowering and raising again counts as a new hand.
const handKeyOf = (hand) => `${hand.socketId}:${hand.raisedAt}`;

// Task 18.2 — Tracks newly raised hands so hosts get one sound and one grouped notice per burst.
export default function useHandAlert({ socketIdRef }) {
    // null until the first snapshot after (re)joining, so hands that were already up don't alert.
    const knownKeysRef = useRef(null);
    const hideTimerRef = useRef(null);
    const lastChimeAtRef = useRef(0);
    const [alertKeys, setAlertKeys] = useState([]);

    const dismissHandAlert = useCallback(() => {
        clearTimeout(hideTimerRef.current);
        setAlertKeys([]);
    }, []);

    useEffect(() => () => clearTimeout(hideTimerRef.current), []);

    const resetKnownHands = () => {
        knownKeysRef.current = null;
        dismissHandAlert();
    };

    const noteRaisedHands = (hands, shouldAlert) => {
        const known = knownKeysRef.current;
        knownKeysRef.current = new Set(hands.map(handKeyOf));
        if (!known || !shouldAlert) return;

        const newKeys = hands
            // A hand restored after a reconnect was already announced when it first went up.
            .filter((hand) => !hand.restored && hand.socketId !== socketIdRef.current && !known.has(handKeyOf(hand)))
            .map(handKeyOf);
        if (newKeys.length === 0) return;

        setAlertKeys((prev) => [...prev, ...newKeys]);
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => setAlertKeys([]), ALERT_VISIBLE_MS);

        const now = Date.now();
        if (now - lastChimeAtRef.current >= CHIME_GAP_MS) {
            lastChimeAtRef.current = now;
            playHandChime();
        }
    };

    // Hands lowered while the notice is showing drop out of it.
    const alertedHandsIn = (hands) => hands.filter((hand) => alertKeys.includes(handKeyOf(hand)));

    return { noteRaisedHands, resetKnownHands, dismissHandAlert, alertedHandsIn };
}
