import React from "react";
import { Hand } from "lucide-react";

// Task 18.1 — Raised-hand marker shown on video tiles and in the People list.
export default function RaisedHandBadge() {
    return (
        <span
            role="img"
            aria-label="Hand raised"
            title="Hand raised"
            className="w-6 h-6 shrink-0 rounded-full bg-[#fdd663] text-[#202124] flex items-center justify-center shadow"
        >
            <Hand className="w-3.5 h-3.5" />
        </span>
    );
}
