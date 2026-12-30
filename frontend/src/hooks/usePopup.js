import { useEffect, useRef, useState } from "react";

// A small popup that closes with Escape or by pressing anywhere outside `ref`, which goes around it and its button.
export default function usePopup() {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (e) => {
            if (!ref.current?.contains(e.target)) setOpen(false);
        };
        // Before anything else gets it, so Escape only closes the popup.
        const onKeyDown = (e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown, true);
        };
    }, [open]);

    return { open, setOpen, ref };
}
