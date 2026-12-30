import { useEffect, useState } from "react";

// Callback ref so the observer re-attaches when the element mounts again, e.g. after a layout switch.
export default function useElementSize() {
    const [el, setEl] = useState(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        if (!el || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            setSize((prev) =>
                prev.width === Math.round(width) && prev.height === Math.round(height)
                    ? prev
                    : { width: Math.round(width), height: Math.round(height) }
            );
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [el]);
    return [setEl, size];
}
