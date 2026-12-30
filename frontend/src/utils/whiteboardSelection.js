import { BOARD_LIMIT, areaOf, isStrokeTouched, toCoordinate } from "./whiteboardDraw.js";
import { isConnector, isLineShape, isPen, isText, shapeEndWithShift } from "./whiteboardShapes.js";
import { FONT_FAMILY, layoutTextBox, textBoxAt } from "./whiteboardText.js";

// Task 24.7 — Finding, moving and resizing the selected strokes. Sizes in pixels stay the same at every zoom.
const FRAME_GAP_PX = 8;
const HANDLE_RADIUS_PX = 5;
const MIN_SIZE_PX = 8;
const COLOR = "#1a73e8";
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]];

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const distance = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);

// The parts of a long line are one item.
const itemsOf = (strokes) => {
    const items = new Map();
    strokes.forEach((stroke) => {
        if (!items.has(stroke.lineId)) items.set(stroke.lineId, []);
        items.get(stroke.lineId).push(stroke);
    });
    return items;
};

// What to show around the selected strokes. A single line or arrow is held by its two ends, a single text box by its
// sides, because its height follows the text, and everything else by the corners of a frame. Connectors can't be held,
// because they follow what they join. Null when nothing is selected.
export const describeSelection = (selected, zoom) => {
    if (selected.length === 0) return null;
    const connectors = selected.filter(({ type }) => isConnector(type));
    const movable = selected.filter(({ type }) => !isConnector(type));
    const strokes = movable.length > 0 ? movable : connectors;
    const connectorBoxes = selected.length > 1 ? connectors.map((stroke) => areaOf([stroke])) : [];
    if (strokes.length === 1 && isLineShape(strokes[0].type)) {
        const [a, b] = strokes[0].points;
        return { frame: null, boxes: connectorBoxes, middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], handles: [{ at: a, end: 0 }, { at: b, end: 1 }] };
    }
    const gap = FRAME_GAP_PX / zoom;
    const area = areaOf(strokes);
    const frame = { left: area.left - gap, top: area.top - gap, right: area.right + gap, bottom: area.bottom + gap };
    if (strokes.length === 1 && isText(strokes[0].type)) {
        const middle = [(frame.left + frame.right) / 2, (frame.top + frame.bottom) / 2];
        return { frame, boxes: connectorBoxes, middle, handles: [{ at: [frame.left, middle[1]], side: 0 }, { at: [frame.right, middle[1]], side: 1 }] };
    }
    const items = itemsOf(movable);
    return {
        frame,
        boxes: [...(items.size > 1 ? [...items.values()].map((parts) => areaOf(parts)) : []), ...connectorBoxes],
        middle: [(frame.left + frame.right) / 2, (frame.top + frame.bottom) / 2],
        handles: movable.length === 0 ? [] : CORNERS.map(([x, y]) => ({ at: [x ? frame.right : frame.left, y ? frame.bottom : frame.top], corner: [x, y] })),
    };
};

// Task 24.10 — Where a connector meets something, that is what is meant, because a connector can't be dragged.
const joinedAt = ({ from, to, points: [a, b] }, strokes, point, reach) => {
    const [id, end] = distance(point, a) < distance(point, b) ? [from, a] : [to, b];
    const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (distance(point, end) > reach || distance(point, end) >= distance(point, middle)) return null;
    return strokes.find((stroke) => stroke.id === id && isStrokeTouched(stroke, point, point, reach));
};

// What is under the pointer: { handle }, { lineId } of the topmost item, { inside: true } the frame, or null.
export const targetAt = (selection, strokes, point, { reach, handleReach }) => {
    // Nearer to the middle means moving, so something tiny can still be moved.
    const handle = selection?.handles.find(
        ({ at }) => distance(at, point) <= handleReach && distance(at, point) < distance(selection.middle, point)
    );
    if (handle) return { handle };
    const hit = strokes.findLast((stroke) => isStrokeTouched(stroke, point, point, reach));
    const joined = hit && isConnector(hit.type) ? joinedAt(hit, strokes, point, reach) : null;
    if (hit) return { lineId: (joined || hit).lineId };
    const frame = selection?.frame;
    const [x, y] = point;
    return frame && x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom ? { inside: true } : null;
};

export const cursorFor = (target) => {
    if (!target) return "default";
    if (target.handle?.side !== undefined) return "ew-resize";
    const corner = target.handle?.corner;
    if (corner) return corner[0] === corner[1] ? "nwse-resize" : "nesw-resize";
    return "move";
};

// The items that are completely inside the box.
export const itemsInBox = (strokes, [ax, ay], [bx, by]) =>
    [...itemsOf(strokes)]
        .filter(([, parts]) => {
            const { left, top, right, bottom } = areaOf(parts);
            return left >= Math.min(ax, bx) && right <= Math.max(ax, bx) && top >= Math.min(ay, by) && bottom <= Math.max(ay, by);
        })
        .map(([lineId]) => lineId);

const roundPoints = (stroke) => ({ ...stroke, points: stroke.points.map((point) => point.map(toCoordinate)) });

// The stroke scaled around a point and then moved. Pen lines keep their points and get a new `place` (see `linesOf` in
// whiteboardDraw.js), and lines keep their width.
const transform = (stroke, { scale: [scaleX, scaleY] = [1, 1], around: [ax, ay] = [0, 0], move: [dx, dy] = [0, 0] }) => {
    const to = ([x, y]) => [(x - ax) * scaleX + ax + dx, (y - ay) * scaleY + ay + dy];
    // Text keeps its font size and wraps again.
    if (isText(stroke.type) && (scaleX !== 1 || scaleY !== 1)) {
        const { left, top, width, height } = layoutTextBox(stroke);
        const resized = { ...stroke, boxWidth: stroke.boxWidth === null ? null : Math.max(Math.round(width * scaleX * 10) / 10, 1) };
        const after = layoutTextBox(resized);
        const [x, y] = to([left + width / 2, top + height / 2]);
        return roundPoints(textBoxAt(resized, x - after.width / 2, y - after.height / 2));
    }
    if (!isPen(stroke.type)) return { ...stroke, points: stroke.points.map((point) => to(point).map(toCoordinate)) };
    const [placeX, placeY, x, y] = stroke.place || [1, 1, 0, 0];
    const short = (value) => Number(value.toPrecision(7));
    return {
        ...stroke,
        place: [short(placeX * scaleX), short(placeY * scaleY), ...to([x, y]).map((value) => Math.round(value * 100) / 100)],
    };
};

// All of these return changed copies. Nothing can be moved or resized past the edge of the board.
export const moveBy = (strokes, dx, dy) => {
    const { left, top, right, bottom } = areaOf(strokes);
    // Whole tenths, like the points of a shape, so everything selected moves equally far.
    const limit = (value, low, high) =>
        clamp(Math.round(value * 10) / 10, Math.min(0, -BOARD_LIMIT - low), Math.max(0, BOARD_LIMIT - high));
    const move = [limit(dx, left, right), limit(dy, top, bottom)];
    return strokes.map((stroke) => transform(stroke, { move }));
};

// `corner` is the one being dragged; the opposite one stays where it is.
export const resizeBy = (strokes, corner, moved, withShift, zoom) => {
    const area = areaOf(strokes, false);
    const axes = [[area.left, area.right], [area.top, area.bottom]].map(([low, high], i) => {
        const size = high - low;
        const direction = corner[i] ? 1 : -1;
        const anchor = corner[i] ? low : high;
        const room = Math.max(BOARD_LIMIT - direction * anchor, size);
        const wanted = clamp(size + direction * moved[i], Math.min(size, MIN_SIZE_PX / zoom), room);
        // Something with no width or height, like a straight pen line, can only grow the other way.
        return { anchor, flat: size < 0.5, scale: wanted / size, most: room / size };
    });
    const free = axes.filter(({ flat }) => !flat);
    const even = Math.min(Math.max(...free.map(({ scale }) => scale)), ...free.map(({ most }) => most));
    const scale = axes.map((axis) => {
        if (axis.flat) return 1;
        return withShift ? even : axis.scale;
    });
    return strokes.map((stroke) => transform(stroke, { scale, around: axes.map(({ anchor }) => anchor) }));
};

// Task 24.9 — Drags the left (0) or right (1) side of a text box. The other side stays where it is.
export const resizeSide = (stroke, side, moved, zoom) => {
    const { left, top, width } = layoutTextBox(stroke);
    const edge = clamp((side ? left + width : left) + moved, -BOARD_LIMIT, BOARD_LIMIT);
    const wanted = side ? edge - left : left + width - edge;
    const boxWidth = Math.round(Math.max(wanted, stroke.fontSize, MIN_SIZE_PX / zoom) * 10) / 10;
    return roundPoints(textBoxAt({ ...stroke, boxWidth }, side ? left : left + width - boxWidth, top));
};

export const moveEnd = (stroke, end, point, withShift) => {
    const other = stroke.points[1 - end];
    const to = (withShift ? shapeEndWithShift(stroke.type, other, point, BOARD_LIMIT) : point).map(toCoordinate);
    return { ...stroke, points: end === 0 ? [to, other] : [other, to] };
};

const LABEL_HEIGHT_PX = 20;
const LABEL_NAME_LENGTH = 24;

// Task 24.8 — Who is writing where: a frame and a name above it, the same size at every zoom. `pixel` is one screen pixel
// in board units.
export const drawEditors = (ctx, editors, pixel) => {
    editors.forEach(({ name, stroke }) => {
        const { left, top, right, bottom } = areaOf([stroke], false);
        ctx.strokeStyle = COLOR;
        ctx.lineJoin = "miter";
        ctx.lineWidth = pixel * 2;
        ctx.strokeRect(left, top, right - left, bottom - top);

        const shortName = name.length > LABEL_NAME_LENGTH ? `${name.slice(0, LABEL_NAME_LENGTH - 1)}…` : name;
        ctx.save();
        ctx.translate(left - pixel, top - LABEL_HEIGHT_PX * pixel);
        ctx.scale(pixel, pixel);
        ctx.font = `500 12px ${FONT_FAMILY}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const label = `${shortName} is editing`;
        ctx.fillStyle = COLOR;
        ctx.fillRect(0, 0, ctx.measureText(label).width + 12, LABEL_HEIGHT_PX);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, 6, LABEL_HEIGHT_PX / 2 + 1);
        ctx.restore();
    });
};

// `pixel` is one screen pixel in board units.
export const drawSelection = (ctx, { frame, boxes = [], handles = [], marquee }, pixel) => {
    const outline = ({ left, top, right, bottom }) => ctx.strokeRect(left, top, right - left, bottom - top);
    ctx.strokeStyle = COLOR;
    ctx.lineJoin = "miter";
    ctx.lineWidth = pixel;
    boxes.forEach(outline);
    if (marquee) {
        ctx.fillStyle = "rgba(26, 115, 232, 0.1)";
        ctx.fillRect(marquee.left, marquee.top, marquee.right - marquee.left, marquee.bottom - marquee.top);
        outline(marquee);
    }
    ctx.lineWidth = pixel * 1.5;
    if (frame) outline(frame);
    ctx.fillStyle = "#ffffff";
    handles.forEach(({ at: [x, y] }) => {
        ctx.beginPath();
        ctx.arc(x, y, HANDLE_RADIUS_PX * pixel, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    });
};
