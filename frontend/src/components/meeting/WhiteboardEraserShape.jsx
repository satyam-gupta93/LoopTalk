import React from "react";

// The eraser in its real size, with its middle where this is put. The dark and the light edge keep it visible on any
// background.
export default function WhiteboardEraserShape({ box: [width, height], shape }) {
    return (
        <span
            className={`absolute -translate-1/2 box-border bg-white/50 border border-[#1f1f1f] ring-1 ring-white ${shape === "circle" ? "rounded-full" : "rounded-[2px]"}`}
            style={{ width, height }}
        />
    );
}
