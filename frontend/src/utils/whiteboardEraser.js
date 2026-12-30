import { areaOf, isStrokeTouched, linesOf, placedPoints } from "./whiteboardDraw.js";
import { joinGaps, partsLeft, sliceLine } from "./whiteboardGaps.js";
import { hasText } from "./whiteboardShapes.js";

// The kinds of eraser. Those that `cut` only erase the part of a pen line they touch and leave everything else alone; the
// others remove whatever they touch completely. Sizes are screen pixels, so zooming in makes any of them more exact.
export const ERASERS = [
    { type: "standard", label: "Standard", cuts: true, shapes: ["circle", "rectangle"], size: 20, min: 5, max: 100 },
    { type: "block", label: "Block", cuts: true, shapes: ["rectangle"], size: 60, min: 5, max: 100, height: 0.6 },
    { type: "precision", label: "Precision", cuts: true, shapes: ["circle"], size: 8, min: 5, max: 20 },
    { type: "stroke", label: "Stroke", cuts: false, shapes: ["circle", "rectangle"], size: 20, min: 5, max: 100 },
    { type: "lasso", label: "Lasso", cuts: false, shapes: [] },
];
export const eraserInfo = (type) => ERASERS.find((eraser) => eraser.type === type);
// Width and height on the screen.
export const eraserBox = (type, size) => [size, size * (eraserInfo(type).height || 1)];

// What is left of a line is erased too when it is shorter than this share of the line's width, because it would only be a
// dot.
const CRUMB_SHARE = 0.25;

const WHOLE = [0, 1];
const both = (a, b) => {
    if (!a || !b) return null;
    const part = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
    return part[0] <= part[1] ? part : null;
};
// Where a value that goes evenly from `start` to `end` is at most `limit` away from 0.
const within = (start, end, limit) => {
    const change = end - start;
    if (change === 0) return Math.abs(start) <= limit ? WHOLE : null;
    const [a, b] = [(-limit - start) / change, (limit - start) / change];
    return both(WHOLE, a < b ? [a, b] : [b, a]);
};
const withinCircle = ([ax, ay], [bx, by], [x, y], radius) => {
    const [dx, dy, fromX, fromY] = [bx - ax, by - ay, ax - x, ay - y];
    const lengthSquared = dx * dx + dy * dy;
    const outside = fromX * fromX + fromY * fromY - radius * radius;
    if (lengthSquared === 0) return outside <= 0 ? WHOLE : null;
    const half = fromX * dx + fromY * dy;
    const root = half * half - lengthSquared * outside;
    if (root < 0) return null;
    return both(WHOLE, [(-half - Math.sqrt(root)) / lengthSquared, (-half + Math.sqrt(root)) / lengthSquared]);
};

// Which part of the straight line from `a` to `b` an eraser touches while it moves from one point to the next, as shares
// of it, or null. Checking the whole movement means a quick swipe doesn't jump over anything. `reach` is half the
// line's width.
const touchedPart = (a, b, from, to, { shape, half: [halfWidth, halfHeight] }, reach) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const [middleX, middleY] = [from[0] + dx / 2, from[1] + dy / 2];
    // How far to the side of the movement, and along it.
    const aside = ([x, y]) => dx * (y - from[1]) - dy * (x - from[0]);
    const along = ([x, y]) => dx * (x - middleX) + dy * (y - middleY);
    if (shape === "rectangle") {
        const [width, height] = [halfWidth + reach, halfHeight + reach];
        return both(
            both(
                within(a[0] - middleX, b[0] - middleX, Math.abs(dx) / 2 + width),
                within(a[1] - middleY, b[1] - middleY, Math.abs(dy) / 2 + height)
            ),
            within(aside(a), aside(b), Math.abs(dx) * height + Math.abs(dy) * width)
        );
    }
    const radius = halfWidth + reach;
    const length = Math.hypot(dx, dy);
    const parts = [withinCircle(a, b, from, radius)];
    if (length > 0) {
        parts.push(
            withinCircle(a, b, to, radius),
            both(within(along(a), along(b), (length * length) / 2), within(aside(a), aside(b), radius * length))
        );
    }
    const touched = parts.filter(Boolean);
    if (touched.length === 0) return null;
    return [Math.min(...touched.map(([start]) => start)), Math.max(...touched.map(([, end]) => end))];
};

// The area an eraser passes over.
export const sweptArea = (from, to, { half: [halfWidth, halfHeight] }) => ({
    left: Math.min(from[0], to[0]) - halfWidth,
    top: Math.min(from[1], to[1]) - halfHeight,
    right: Math.max(from[0], to[0]) + halfWidth,
    bottom: Math.max(from[1], to[1]) + halfHeight,
});

const lengthOf = (points) =>
    points.reduce((sum, [x, y], i) => (i === 0 ? 0 : sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1])), 0);

// What an eraser that cuts does to a pen line: { cut, gaps }, the parts it erased and everything that is gone by now, or
// null when it erased nothing new.
export const cutLine = (stroke, from, to, eraser) => {
    const points = placedPoints(stroke);
    const reach = stroke.width / 2;
    const before = stroke.gaps || [];
    if (points.length === 1) {
        return touchedPart(points[0], points[0], from, to, eraser, reach) ? { cut: [[0, 0]], gaps: [[0, 0]] } : null;
    }
    const touched = [];
    for (let i = 1; i < points.length; i += 1) {
        const part = touchedPart(points[i - 1], points[i], from, to, eraser, reach);
        if (!part) continue;
        const [start, end] = [Math.floor((i - 1 + part[0]) * 1000) / 1000, Math.ceil((i - 1 + part[1]) * 1000) / 1000];
        if (end > start) touched.push([start, Math.min(end, points.length - 1)]);
    }
    if (touched.length === 0) return null;
    const joined = joinGaps([...before, ...touched]);
    if (joined.length === before.length && joined.every(([start, end], i) => start === before[i][0] && end === before[i][1])) {
        return null;
    }
    const crumbs = partsLeft(points.length, joined).filter((part) => lengthOf(sliceLine(points, part)) < stroke.width * CRUMB_SHARE);
    return { cut: joinGaps([...touched, ...crumbs]), gaps: joinGaps([...joined, ...crumbs]) };
};

// Whether an eraser that removes things completely touches this one. A shape is erased by its lines, not by the empty space
// inside it. Notes and text have no empty space.
export const isErased = (stroke, from, to, eraser) => {
    if (hasText(stroke.type)) {
        const { left, top, right, bottom } = areaOf([stroke], false);
        if (from[0] >= left && from[0] <= right && from[1] >= top && from[1] <= bottom) return true;
    }
    const reach = stroke.width / 2;
    return linesOf(stroke).some((points) =>
        points.length === 1
            ? touchedPart(points[0], points[0], from, to, eraser, reach)
            : points.some((point, i) => i > 0 && touchedPart(points[i - 1], point, from, to, eraser, reach))
    );
};

// Counts how often the outline goes round the point, so a loop drawn across itself has no hole in it.
const isInside = ([x, y], outline) => {
    let turns = 0;
    outline.forEach(([bx, by], i) => {
        const [ax, ay] = outline.at(i - 1);
        const side = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        if (ay <= y && by > y && side > 0) turns += 1;
        else if (ay > y && by <= y && side < 0) turns -= 1;
    });
    return turns !== 0;
};

// Whether any part of something is in the loop that was drawn around it. The loop closes with a straight line.
export const isInLasso = (stroke, outline) =>
    linesOf(stroke).some(([first]) => isInside(first, outline)) ||
    outline.some((point, i) => isStrokeTouched(stroke, outline.at(i - 1), point, 0));

const LASSO_COLOR = "#d93025";

// `pixel` is one screen pixel in board units.
export const drawLasso = (ctx, [first, ...rest], pixel) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(first[0], first[1]);
    rest.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fillStyle = "rgba(217, 48, 37, 0.1)";
    ctx.fill("nonzero");
    ctx.strokeStyle = LASSO_COLOR;
    ctx.lineJoin = "round";
    ctx.lineWidth = pixel * 1.5;
    ctx.setLineDash([pixel * 6, pixel * 4]);
    ctx.stroke();
    ctx.restore();
};
