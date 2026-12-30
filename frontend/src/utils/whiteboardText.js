// Tasks 24.8 & 24.9 — Text on the whiteboard: the font, how it wraps, and text boxes. Sticky notes are in whiteboardNotes.js.

// How much people can write, by `type`. The server refuses longer texts (backend/src/utils/whiteboard.js).
export const TEXT_LIMITS = { note: 500, text: 2000 };

// Text is always measured at this size and then scaled, so it wraps the same at every zoom and font size. The box people
// type in (WhiteboardTextEditor.jsx) uses the same font, size and line height.
export const BASE_FONT_SIZE = 20;
export const FONT_FAMILY = "Inter, system-ui, sans-serif";
export const LINE_HEIGHT = 1.25;
const fontOf = (weight) => `${weight} ${BASE_FONT_SIZE}px ${FONT_FAMILY}`;

// Line breaks are the only control characters kept, as on the server.
export const cleanText = (text, limit) =>
    text.replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]/gu, " ").slice(0, limit);

// The font comes from the web, one part per alphabet, so a text can need a part that isn't there yet. Everything measured
// without it is thrown away once it has arrived.
const fonts = globalThis.document?.fonts;
const fontListeners = [];
const forgetMeasured = () => fontListeners.forEach((forget) => forget());
export const onFontLoaded = (forget) => fontListeners.push(forget);
export const loadFont = (weight, text) => Promise.resolve(fonts?.load(fontOf(weight), text || " ")).catch(() => {});
fonts?.addEventListener("loadingdone", forgetMeasured);

const contexts = new Map();
export const measure = (text, weight) => {
    let ctx = contexts.get(weight);
    if (!ctx) {
        ctx = document.createElement("canvas").getContext("2d");
        ctx.font = fontOf(weight);
        ctx.textRendering = "geometricPrecision";
        contexts.set(weight, ctx);
    }
    return ctx.measureText(text);
};

// What stays together on a line, with the spaces after it: words, parts up to a hyphen, and in scripts that don't use
// spaces, single characters with the punctuation that can't start a line.
const PIECES =
    /(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}][\p{Pe}\p{Pf}、。，．！？：；ー]*|[^\s\-\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+-*|-+)\s*|\s+/gu;
const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export const readParagraphs = (text, weight) =>
    text.split("\n").map((paragraph) =>
        (paragraph.match(PIECES) || []).map((piece) => {
            const word = piece.trimEnd();
            return { piece, word, width: measure(piece, weight).width, wordWidth: measure(word, weight).width };
        })
    );

// Letters move a little closer together next to a space, so adding up widths is not exact when it's this close.
const TOO_CLOSE = 3;

// Spaces at the end of a line may stick out, like in a text box. `broken` is true when a word didn't fit on one line.
export const wrap = (paragraphs, width, weight) => {
    const lines = [];
    let broken = false;
    paragraphs.forEach((pieces) => {
        let line = "";
        let used = 0;
        const startLine = () => {
            lines.push(line.trimEnd());
            line = "";
            used = 0;
        };
        pieces.forEach(({ piece, word, width: pieceWidth, wordWidth }) => {
            const room = width - used - wordWidth;
            if (line && (Math.abs(room) < TOO_CLOSE ? measure(line + word, weight).width > width : room < 0)) startLine();
            if (wordWidth <= width) {
                line += piece;
                used += pieceWidth;
                return;
            }
            broken = true;
            for (const { segment } of characters.segment(word)) {
                if (line && measure(line + segment, weight).width > width) startLine();
                line += segment;
            }
            used = measure(line, weight).width;
            line += piece.slice(word.length);
            used += pieceWidth - wordWidth;
        });
        startLine();
    });
    return { lines, broken };
};

// `x` is the left edge, middle or right edge of the lines, depending on `align`. Expects a context set to board units.
export const drawLines = (ctx, lines, { x, top, scale, weight, color, align = "left" }) => {
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = measure("x", weight);
    const lineHeight = BASE_FONT_SIZE * LINE_HEIGHT;
    const baseline = (lineHeight - ascent - descent) / 2 + ascent;
    ctx.save();
    ctx.translate(x, top);
    ctx.scale(scale, scale);
    ctx.font = fontOf(weight);
    ctx.textRendering = "geometricPrecision";
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = color;
    lines.forEach((line, i) => ctx.fillText(line, 0, baseline + i * lineHeight));
    ctx.restore();
};

// Task 24.9 — A text box has one point: the top of its left edge, middle or right edge, depending on `align`. Without a
// `boxWidth` it is as wide as its text, up to a limit. Its height always follows the text.
export const FONT_SIZES = [16, 24, 40, 64, 96];
const WEIGHT = 400;
const BOLD_WEIGHT = 600;
// All of these are for the base font size.
const MAX_LINE_WIDTH = 600;
const EMPTY_WIDTH = 150; // room for the hint
const TYPING_ROOM = 20;
const SHARE_LEFT = { left: 0, center: 0.5, right: 1 };

let layouts = new WeakMap();
onFontLoaded(() => {
    layouts = new WeakMap();
});

// `typingWidth` is for the box to type in. It is a little wider than the text, so it never wraps too early.
export const layoutTextBox = (stroke) => {
    let layout = layouts.get(stroke);
    if (!layout) {
        const { text, fontSize, bold, align, boxWidth, points: [[x, top]] } = stroke;
        const scale = fontSize / BASE_FONT_SIZE;
        const weight = bold ? BOLD_WEIGHT : WEIGHT;
        loadFont(weight, text);
        const wrapWidth = boxWidth === null ? MAX_LINE_WIDTH : boxWidth / scale;
        const { lines } = wrap(readParagraphs(text, weight), wrapWidth, weight);
        const widest = text.trim() ? lines.reduce((most, line) => Math.max(most, measure(line, weight).width), 1) : EMPTY_WIDTH;
        const width = boxWidth ?? widest * scale;
        const typingWidth = boxWidth === null ? Math.min(widest + TYPING_ROOM, wrapWidth) * scale : boxWidth;
        const share = SHARE_LEFT[align];
        layout = {
            x, top, width, scale, weight, lines, typingWidth,
            left: x - width * share,
            typingLeft: x - typingWidth * share,
            height: lines.length * fontSize * LINE_HEIGHT,
        };
        layouts.set(stroke, layout);
    }
    return layout;
};

// Moves the text box so that its top left corner is here.
export const textBoxAt = (stroke, left, top) => ({
    ...stroke,
    points: [[left + layoutTextBox(stroke).width * SHARE_LEFT[stroke.align], top]],
});

export const drawTextBox = (ctx, stroke, color) => {
    if (!stroke.text) return;
    const { x, top, scale, weight, lines } = layoutTextBox(stroke);
    drawLines(ctx, lines, { x, top, scale, weight, color, align: stroke.align });
};

// Wait for this before making an image.
const NOTE_WEIGHT = 500;
export const loadTextFonts = async (strokes) => {
    const textFor = (isWanted) => strokes.filter(isWanted).map(({ text = "" }) => text).join("");
    await Promise.all([
        loadFont(NOTE_WEIGHT, textFor(({ type }) => type === "note")),
        loadFont(WEIGHT, textFor(({ type, bold }) => type === "text" && !bold)),
        loadFont(BOLD_WEIGHT, textFor(({ type, bold }) => type === "text" && bold)),
    ]);
    forgetMeasured();
};
