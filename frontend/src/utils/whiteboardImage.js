import { downloadFile, fileTime } from "./downloadFile";
import { DEFAULT_BACKGROUND, DEFAULT_PATTERN, isDark } from "./whiteboardBackground";
import { placeConnectors } from "./whiteboardConnectors";
import { HOME_AREA, drawPattern, drawStroke, drawingArea } from "./whiteboardDraw";
import { loadTextFonts } from "./whiteboardText";

const MARGIN = 40;
// Phones can't make a much larger image, so a very wide drawing is scaled down.
const MAX_SIZE = 4096;
// About how large an image is shown. The pattern is made for that, so its lines aren't too close together in a larger one.
const SHOWN_SIZE = 1600;

// Task 24.3 — The whole board on its background. The PNG and the board in History both come from here. Text may still get
// another font when it is drawn before `loadTextFonts` is done.
export const paintBoard = (canvas, savedStrokes, { background = DEFAULT_BACKGROUND, pattern = DEFAULT_PATTERN } = {}) => {
    const strokes = placeConnectors(savedStrokes);
    const area = drawingArea(strokes);
    const margin = area === HOME_AREA ? 0 : MARGIN;
    const width = area.right - area.left + margin * 2;
    const height = area.bottom - area.top + margin * 2;
    const scale = Math.min(1, MAX_SIZE / Math.max(width, height));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const ratio = Math.max(1, Math.max(canvas.width, canvas.height) / SHOWN_SIZE);
    const shown = { left: area.left - margin, top: area.top - margin, right: area.right + margin, bottom: area.bottom + margin };
    drawPattern(ctx, shown, scale / ratio, ratio, pattern, background);
    ctx.setTransform(scale, 0, 0, scale, (margin - area.left) * scale, (margin - area.top) * scale);
    // Keeps the lines of a very spread-out drawing visible when the image is shown smaller, as it is in History.
    const minWidth = Math.max(canvas.width, canvas.height) / 800 / scale;
    const dark = isDark(background);
    strokes.forEach((stroke) => drawStroke(ctx, stroke, minWidth, dark));
};

export const downloadBoard = async (strokes, code, date, look) => {
    await loadTextFonts(strokes);
    const canvas = document.createElement("canvas");
    paintBoard(canvas, strokes, look);
    canvas.toBlob((blob) => {
        if (blob) downloadFile(blob, `looptalk-whiteboard-${code}-${fileTime(date)}.png`);
    }, "image/png");
};
