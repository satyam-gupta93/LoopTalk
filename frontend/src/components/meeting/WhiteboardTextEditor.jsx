import React, { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { inkOn } from "../../utils/whiteboardBackground";
import { NOTE_FONT_WEIGHT, NOTE_TEXT_COLOR, layoutNote } from "../../utils/whiteboardNotes";
import { isNote } from "../../utils/whiteboardShapes";
import { BASE_FONT_SIZE, FONT_FAMILY, LINE_HEIGHT, TEXT_LIMITS, layoutTextBox } from "../../utils/whiteboardText";

// Where the text goes, in board units.
const layoutOf = (stroke, dark) => {
    if (isNote(stroke.type)) {
        const { left, top, padding, innerWidth, innerHeight, size } = layoutNote(stroke);
        return {
            left: left + padding, top: top + padding, width: innerWidth, height: innerHeight,
            scale: size / BASE_FONT_SIZE, weight: NOTE_FONT_WEIGHT, align: "left", color: NOTE_TEXT_COLOR,
        };
    }
    const { typingLeft, top, typingWidth, height, scale, weight } = layoutTextBox(stroke);
    return { left: typingLeft, top, width: typingWidth, height, scale, weight, align: stroke.align, color: inkOn(stroke.color, dark) };
};

// Tasks 24.8 & 24.9 — The box someone types in. It lies exactly on the note or text box, where the canvas leaves the text
// out meanwhile. The text always has the same font size and the whole box is scaled, so it wraps like it does on the canvas.
export default function WhiteboardTextEditor({ board, text, view, size, dark }) {
    const stroke = useSyncExternalStore(board.subscribe, board.getEditedStroke);
    const inputRef = useRef(null);

    useLayoutEffect(() => {
        const input = inputRef.current;
        input?.focus();
        input?.setSelectionRange(input.value.length, input.value.length);
    }, []);

    if (!stroke) return null;
    const layout = layoutOf({ ...stroke, text }, dark);
    const left = (layout.left - view.x) * view.zoom + size.width / 2;
    const top = (layout.top - view.y) * view.zoom + size.height / 2;

    const handleKeyDown = (e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
            board.closeEditor();
        } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b") {
            e.preventDefault();
            board.toggleBold();
        }
    };

    return (
        <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => board.writeText(e.target.value)}
            onKeyDown={handleKeyDown}
            // Switching to another window also blurs it, but then it stays the active element and typing can go on.
            onBlur={(e) => {
                if (document.activeElement !== e.currentTarget) board.closeEditor();
            }}
            maxLength={TEXT_LIMITS[stroke.type]}
            aria-label={isNote(stroke.type) ? "Sticky note text" : "Text"}
            placeholder={isNote(stroke.type) ? "Type a note" : "Type some text"}
            className="absolute left-0 top-0 block m-0 p-0 border-0 outline-none resize-none overflow-hidden bg-transparent placeholder:text-current placeholder:opacity-50 whitespace-pre-wrap touch-none"
            style={{
                width: layout.width / layout.scale + 0.02, // for rounding
                height: layout.height / layout.scale,
                transform: `translate(${left}px, ${top}px) scale(${layout.scale * view.zoom})`,
                transformOrigin: "0 0",
                color: layout.color,
                textAlign: layout.align,
                fontFamily: FONT_FAMILY,
                fontSize: BASE_FONT_SIZE,
                fontWeight: layout.weight,
                lineHeight: LINE_HEIGHT,
                letterSpacing: "normal",
                overflowWrap: "anywhere",
                textRendering: "geometricPrecision",
            }}
        />
    );
}
