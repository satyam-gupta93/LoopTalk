import { inkOn, lineOn } from "./whiteboardBackground.js";
import { changedGaps, partsLeft, sliceLine } from "./whiteboardGaps.js";
import { drawNote } from "./whiteboardNotes.js";
import { drawPenLine } from "./whiteboardPens.js";
import { hasText, isConnector, isNote, isPen, isShape, isText, shapeLines } from "./whiteboardShapes.js";
import { drawTextBox, layoutTextBox } from "./whiteboardText.js";

// Task 24.4 — Points are in board units, the same for everyone whatever their screen size or zoom. The server refuses
// points further than this from the start (backend/src/utils/whiteboard.js).
export const BOARD_LIMIT = 25000;
export const toCoordinate = (value) => Math.round(Math.min(Math.max(value, -BOARD_LIMIT), BOARD_LIMIT) * 10) / 10;
// Where an empty board opens. Before 24.4 this was the whole board.
export const HOME_AREA = { left: 0, top: 0, right: 1600, bottom: 900 };

// Task 24.7 — A pen line that was moved or resized keeps its points and has a `place`: [scaleX, scaleY, moveX, moveY].
// This is where they are now. Remembered per object, like everything below.
const placed = new WeakMap();
export const placedPoints = (stroke) => {
    if (!stroke.place) return stroke.points;
    if (!placed.has(stroke)) {
        const [scaleX, scaleY, moveX, moveY] = stroke.place;
        placed.set(stroke, stroke.points.map(([x, y]) => [x * scaleX + moveX, y * scaleY + moveY]));
    }
    return placed.get(stroke);
};

// What is left of a pen line, as { points, widths }: one part, or several when some of it was erased.
const parts = new WeakMap();
const partsOf = (stroke) => {
    if (!parts.has(stroke)) {
        const points = placedPoints(stroke);
        const { widths, gaps } = stroke;
        const left = gaps?.length > 0
            ? partsLeft(points.length, gaps).map((part) => ({ points: sliceLine(points, part), widths: widths && sliceLine(widths, part) }))
            : [{ points, widths }];
        parts.set(stroke, left);
    }
    return parts.get(stroke);
};

// The lines a stroke is made of, where they are on the board; a pen line is just one, unless some of it was erased.
const lines = new WeakMap();
export const linesOf = (stroke) => {
    if (isPen(stroke.type) && !stroke.place && !stroke.gaps?.length) return [stroke.points];
    if (isText(stroke.type)) {
        const { left, top, right, bottom } = boxOf(stroke);
        return [[[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]];
    }
    if (!lines.has(stroke)) lines.set(stroke, isPen(stroke.type) ? partsOf(stroke).map(({ points }) => points) : shapeLines(stroke));
    return lines.get(stroke);
};

const drawShape = (ctx, stroke, width, color) => {
    const { type, points: [[ax, ay], [bx, by]] } = stroke;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (type === "circle") {
        ctx.ellipse((ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2, 0, 0, Math.PI * 2);
    } else {
        linesOf(stroke).forEach(([first, ...rest]) => {
            ctx.moveTo(first[0], first[1]);
            rest.forEach(([x, y]) => ctx.lineTo(x, y));
        });
    }
    ctx.stroke();
};

// Expects a context already set to board units. `minWidth` keeps thin lines visible when zoomed far out, and
// `dark` says what kind of background it is on. Notes have their own.
export const drawStroke = (ctx, stroke, minWidth = 0, dark = false) => {
    const { type } = stroke;
    if (isNote(type)) {
        drawNote(ctx, stroke);
        return;
    }
    const color = inkOn(stroke.color, dark);
    if (isText(type)) {
        drawTextBox(ctx, stroke, color);
        return;
    }
    const width = Math.max(stroke.width, minWidth);
    if (isShape(type) || isConnector(type)) {
        drawShape(ctx, stroke, width, color);
        return;
    }
    drawPenLine(ctx, stroke, partsOf(stroke), width, color, dark);
};

const GRID_STEP = 40;
const GRID_MIN_GAP_PX = 16;
// How much they stand out from the background.
const LINE_SHARE = 0.1;
const STRONG_LINE_SHARE = 0.22;
const DOT_SHARE = 0.45;
const DOT_RADIUS_PX = 1.25;

// Task 24.5 — The `pattern` behind the drawing: "grid", "dots", "lines" or "none". Every fifth line stands out. When zooming would bring the lines
// too close together or too far apart, the squares become 5 times larger or smaller, so those lines stay in place.
// Drawn in canvas pixels to keep the lines sharp. `ratio` is how many of those there are per screen pixel.
export const drawPattern = (ctx, { left, top, right, bottom }, zoom, ratio, pattern, background) => {
    if (pattern === "none") return;
    const step = GRID_STEP * 5 ** Math.ceil(Math.log(GRID_MIN_GAP_PX / (GRID_STEP * zoom)) / Math.log(5));
    const scale = zoom * ratio;
    const thickness = Math.max(1, Math.round(ratio));
    const linesBetween = (from, to) => {
        const lines = [];
        const end = Math.floor(Math.min(to, BOARD_LIMIT) / step);
        for (let i = Math.ceil(Math.max(from, -BOARD_LIMIT) / step); i <= end; i += 1) lines.push(i);
        return lines;
    };
    const toX = (x) => Math.round((x - left) * scale);
    const toY = (y) => Math.round((y - top) * scale);
    const startX = toX(Math.max(left, -BOARD_LIMIT));
    const startY = toY(Math.max(top, -BOARD_LIMIT));
    const endX = toX(Math.min(right, BOARD_LIMIT));
    const endY = toY(Math.min(bottom, BOARD_LIMIT));
    const rows = linesBetween(top, bottom);
    const columns = pattern === "lines" ? [] : linesBetween(left, right);
    if (pattern === "dots") {
        const radius = DOT_RADIUS_PX * ratio;
        ctx.fillStyle = lineOn(background, DOT_SHARE);
        ctx.beginPath();
        rows.forEach((row) =>
            columns.forEach((column) => {
                const [x, y] = [toX(column * step), toY(row * step)];
                ctx.moveTo(x + radius, y);
                ctx.arc(x, y, radius, 0, Math.PI * 2);
            })
        );
        ctx.fill();
        return;
    }
    [false, true].forEach((strong) => {
        ctx.fillStyle = lineOn(background, strong ? STRONG_LINE_SHARE : LINE_SHARE);
        const isWanted = (i) => (i % 5 === 0) === strong;
        columns.filter(isWanted).forEach((i) => ctx.fillRect(toX(i * step), startY, thickness, endY - startY));
        rows.filter(isWanted).forEach((i) => ctx.fillRect(startX, toY(i * step), endX - startX, thickness));
    });
};

const boxes = new WeakMap();
const boxOf = (stroke) => {
    // Not remembered here, because it changes when the font arrives.
    if (isText(stroke.type)) {
        const { left, top, width, height } = layoutTextBox(stroke);
        return { left, top, right: left + width, bottom: top + height };
    }
    let box = boxes.get(stroke);
    if (!box) {
        box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        for (const points of linesOf(stroke)) {
            for (const [x, y] of points) {
                box.left = Math.min(box.left, x);
                box.right = Math.max(box.right, x);
                box.top = Math.min(box.top, y);
                box.bottom = Math.max(box.bottom, y);
            }
        }
        boxes.set(stroke, box);
    }
    return box;
};

export const isInArea = (stroke, area) => {
    const box = boxOf(stroke);
    const reach = stroke.width / 2;
    return (
        box.right + reach >= area.left && box.left - reach <= area.right &&
        box.bottom + reach >= area.top && box.top - reach <= area.bottom
    );
};

// The smallest area holding every stroke, or null for an empty board. Without `withWidth` it follows the middle of
// the lines.
export const areaOf = (strokes, withWidth = true) => {
    if (strokes.length === 0) return null;
    const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const stroke of strokes) {
        const box = boxOf(stroke);
        const reach = withWidth ? stroke.width / 2 : 0;
        area.left = Math.min(area.left, box.left - reach);
        area.top = Math.min(area.top, box.top - reach);
        area.right = Math.max(area.right, box.right + reach);
        area.bottom = Math.max(area.bottom, box.bottom + reach);
    }
    return area;
};

// Erasing a little of a line only changes the board there. The curve towards a new end can change up to the point before it.
const isOnlyCut = (before, after) =>
    before.gaps !== after.gaps &&
    ["points", "place", "color", "width", "widths", "pen", "order"].every((name) => before[name] === after[name]);
const cutAreas = (before, after) => {
    const points = placedPoints(after);
    const last = points.length - 1;
    return changedGaps(before.gaps || [], after.gaps || []).map(([start, end]) => {
        const part = points.slice(Math.max(Math.floor(start) - 2, 0), Math.min(Math.ceil(end) + 2, last) + 1);
        const reach = after.width / 2;
        return {
            left: Math.min(...part.map(([x]) => x)) - reach,
            top: Math.min(...part.map(([, y]) => y)) - reach,
            right: Math.max(...part.map(([x]) => x)) + reach,
            bottom: Math.max(...part.map(([, y]) => y)) + reach,
        };
    });
};
// The smallest area with everything that is different between two lists of strokes, or null when nothing is.
export const changedArea = (before, after) => {
    const old = new Map(before.map((stroke) => [stroke.id, stroke]));
    const areas = [];
    after.forEach((stroke) => {
        const known = old.get(stroke.id);
        old.delete(stroke.id);
        if (known === stroke) return;
        if (known && isPen(stroke.type) && isOnlyCut(known, stroke)) areas.push(...cutAreas(known, stroke));
        else areas.push(...[known, stroke].filter(Boolean).map((one) => areaOf([one])));
    });
    old.forEach((stroke) => areas.push(areaOf([stroke])));
    if (areas.length === 0) return null;
    return {
        left: Math.min(...areas.map(({ left }) => left)),
        top: Math.min(...areas.map(({ top }) => top)),
        right: Math.max(...areas.map(({ right }) => right)),
        bottom: Math.max(...areas.map(({ bottom }) => bottom)),
    };
};

// The area to open on or export: the home area, or just the drawing when any of it is outside. A line along the very
// edge of the home area still counts as inside.
const EDGE = 20;
export const drawingArea = (strokes) => {
    const area = areaOf(strokes);
    const isHome =
        !area ||
        (area.left >= HOME_AREA.left - EDGE && area.top >= HOME_AREA.top - EDGE &&
            area.right <= HOME_AREA.right + EDGE && area.bottom <= HOME_AREA.bottom + EDGE);
    return isHome ? HOME_AREA : area;
};

const distanceToSegment = ([x, y], [ax, ay], [bx, by]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const along = lengthSquared === 0 ? 0 : Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / lengthSquared, 0), 1);
    return Math.hypot(x - ax - along * dx, y - ay - along * dy);
};
const side = ([ax, ay], [bx, by], [x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
const segmentsCross = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

// Whether something with this radius touches the stroke while it moves from one point to the next. A shape is touched by its
// lines, not by the empty space inside it. Notes and text have no empty space.
export const isStrokeTouched = (stroke, from, to, radius) => {
    const reach = radius + stroke.width / 2;
    const box = boxOf(stroke);
    if (
        Math.max(from[0], to[0]) < box.left - reach || Math.min(from[0], to[0]) > box.right + reach ||
        Math.max(from[1], to[1]) < box.top - reach || Math.min(from[1], to[1]) > box.bottom + reach
    ) {
        return false;
    }
    if (hasText(stroke.type) && from[0] >= box.left && from[0] <= box.right && from[1] >= box.top && from[1] <= box.bottom) return true;
    return linesOf(stroke).some((points) => {
        if (points.length === 1) return distanceToSegment(points[0], from, to) <= reach;
        return points.some((b, i) => {
            if (i === 0) return false;
            const a = points[i - 1];
            return (
                segmentsCross(a, b, from, to) ||
                distanceToSegment(a, from, to) <= reach || distanceToSegment(b, from, to) <= reach ||
                distanceToSegment(from, a, b) <= reach || distanceToSegment(to, a, b) <= reach
            );
        });
    });
};
