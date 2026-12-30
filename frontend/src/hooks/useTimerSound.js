import { useEffect, useRef } from "react";
import { playTimerEndSound } from "../utils/meetingMedia";

// Task 22.2 — Plays the end sound once per timer on this device. It only plays for a timer this page has seen
// running, so joining late or refreshing after the end stays silent, and reconnecting never repeats it.
export default function useTimerSound(timer, muted) {
    const seenIdRef = useRef(null);
    const finishedIdRef = useRef(null);
    const mutedRef = useRef(muted);
    mutedRef.current = muted;

    useEffect(() => {
        if (!timer) return;
        const finish = () => {
            if (seenIdRef.current !== timer.id || finishedIdRef.current === timer.id) return;
            finishedIdRef.current = timer.id;
            if (!mutedRef.current) playTimerEndSound();
        };
        const msLeft = timer.remainingMs ?? timer.endsAt - Date.now();
        if (msLeft <= 0) {
            finish();
            return;
        }
        seenIdRef.current = timer.id;
        if (timer.endsAt == null) return;
        const id = setTimeout(finish, msLeft);
        return () => clearTimeout(id);
    }, [timer]);
}
