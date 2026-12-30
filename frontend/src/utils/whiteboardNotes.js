import { BASE_FONT_SIZE, LINE_HEIGHT, drawLines, loadFont, onFontLoaded, readParagraphs, wrap } from "./whiteboardText.js";

// Task 24.8 — Sticky notes: how their text is laid out and drawn. A note has two `points`, opposite corners, and a `text`.
export const NOTE_COLORS = [
    { value: "#fef08a", label: "Yellow" },
    { value: "#fed7aa", label: "Orange" },
    { value: "#fbcfe8", label: "Pink" },
    { value: "#ddd6fe", label: "Purple" },
    { value: "#bfdbfe", label: "Blue" },
    { value: "#bbf7d0", label: "Green" },
];
export const NOTE_TEXT_COLOR = "#1f1f1f";
export const NOTE_FONT_WEIGHT = 500;
const EDGE_COLOR = "rgba(0, 0, 0, 0.18)";

// As a share of the note's shorter side.
const PADDING = 0.08;
const MAX_FONT_SIZE = 0.12;
// Text shrinks to this share of the largest size before a long word is broken.
const KEEP_WORDS_ABOVE = 0.5;

const MAX_LAYOUTS = 6000; // more than a full board
const layouts = new Map();
onFontLoaded(() => layouts.clear());

const boxOfNote = ({ points: [[ax, ay], [bx, by]] }) => ({
    left: Math.min(ax, bx),
    top: Math.min(ay, by),
    width: Math.round(Math.abs(bx - ax) * 10) / 10,
    height: Math.round(Math.abs(by - ay) * 10) / 10,
});

// The largest font size at which the text fits, and its lines, in board units.
const fitText = (text, width, height) => {
    const largest = Math.min(width, height) * MAX_FONT_SIZE;
    const padding = Math.min(width, height) * PADDING;
    const innerWidth = width - padding * 2;
    const innerHeight = height - padding * 2;
    const shared = { padding, innerWidth, innerHeight };
    if (largest <= 0 || !text) return { ...shared, size: largest, lines: [] };

    const paragraphs = readParagraphs(text, NOTE_FONT_WEIGHT);
    const tryAt = (size) => {
        const { lines, broken } = wrap(paragraphs, (innerWidth / size) * BASE_FONT_SIZE, NOTE_FONT_WEIGHT);
        const fits = lines.length * size * LINE_HEIGHT <= innerHeight && (!broken || size <= largest * KEEP_WORDS_ABOVE);
        return fits ? { ...shared, size, lines } : null;
    };
    let best = tryAt(largest);
    let low = 0;
    let high = largest;
    while (!best || (low > 0 && high - low > low * 0.01)) {
        const middle = (low + high) / 2;
        const found = tryAt(middle);
        if (found) {
            best = found;
            low = middle;
        } else {
            high = middle;
        }
    }
    return best;
};

export const layoutNote = (note) => {
    const { left, top, width, height } = boxOfNote(note);
    const key = `${width} ${height} ${note.text}`;
    let layout = layouts.get(key);
    if (!layout) {
        loadFont(NOTE_FONT_WEIGHT, note.text);
        layout = fitText(note.text, width, height);
        if (layouts.size >= MAX_LAYOUTS) layouts.clear();
        layouts.set(key, layout);
    }
    return { ...layout, left, top, width, height };
};

// Expects a context set to board units.
export const drawNote = (ctx, note) => {
    const { left, top, width, height, padding, size, lines } = layoutNote(note);
    ctx.fillStyle = note.color;
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = EDGE_COLOR;
    ctx.lineWidth = note.width;
    ctx.lineJoin = "miter";
    ctx.strokeRect(left, top, width, height);
    if (lines.length === 0) return;
    drawLines(ctx, lines, {
        x: left + padding,
        top: top + padding,
        scale: size / BASE_FONT_SIZE,
        weight: NOTE_FONT_WEIGHT,
        color: NOTE_TEXT_COLOR,
    });
};
