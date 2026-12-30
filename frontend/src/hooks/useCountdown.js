import { useEffect, useState } from "react";

const secondsLeftOf = (timer) => {
    if (!timer) return 0;
    return Math.max(0, Math.ceil((timer.remainingMs ?? timer.endsAt - Date.now()) / 1000));
};

// Task 22.1 — Whole seconds left on the meeting timer, whose `endsAt` is on this device's clock.
// Always worked out from the end time, so a slow or sleeping tab is right again as soon as it wakes.
// Task 22.2 — `status` is "running", "paused", "ended", or null when there is no timer.
export default function useCountdown(timer) {
    const [, setShown] = useState(null);
    const isRunning = timer?.endsAt != null;

    useEffect(() => {
        if (!isRunning) return;
        // Checked more often than once a second so every screen changes at nearly the same moment.
        const update = () => setShown(secondsLeftOf(timer));
        update();
        const id = setInterval(update, 200);
        return () => clearInterval(id);
    }, [timer, isRunning]);

    const secondsLeft = secondsLeftOf(timer);
    let status = null;
    if (timer) status = !isRunning ? "paused" : secondsLeft > 0 ? "running" : "ended";
    return { secondsLeft, status };
}
