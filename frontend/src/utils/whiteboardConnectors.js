import { areaOf, linesOf, toCoordinate } from "./whiteboardDraw.js";
import { canConnect, curveBend, isConnector, isText } from "./whiteboardShapes.js";

// Task 24.10 — A connector only knows the ids of the two things it joins, `from` and `to`. Where it starts and ends is
// worked out here, so it follows them on every screen without anything being sent.

// Text has no edge of its own, so the connector stops a little before it.
const TEXT_GAP = 8;

const middleOf = ({ left, top, right, bottom }) => [(left + right) / 2, (top + bottom) / 2];
const endAt = (stroke) => ({
    middle: middleOf(areaOf([stroke], false)),
    edge: linesOf(stroke)[0],
    gap: isText(stroke.type) ? TEXT_GAP : stroke.width / 2,
});
// While a connector is being drawn, it ends at the pointer.
const pointerEnd = (point) => ({ middle: point, edge: [], gap: 0 });

// Where the way from the middle of something to a point leaves it.
const leaveAt = ({ middle: [x, y], edge, gap }, towards, withGap) => {
    const length = Math.hypot(towards[0] - x, towards[1] - y);
    if (length === 0 || edge.length === 0) return [x, y];
    const [dx, dy] = [(towards[0] - x) / length, (towards[1] - y) / length];
    let furthest = 0;
    edge.forEach(([bx, by], i) => {
        if (i === 0) return;
        const [ax, ay] = edge[i - 1];
        const [sideX, sideY] = [bx - ax, by - ay];
        const cross = dx * sideY - dy * sideX;
        if (cross === 0) return;
        const along = ((ax - x) * dy - (ay - y) * dx) / cross;
        // A little room, so nothing slips through a corner.
        if (along < -1e-9 || along > 1 + 1e-9) return;
        furthest = Math.max(furthest, ((ax - x) * sideY - (ay - y) * sideX) / cross);
    });
    const reach = furthest + (withGap ? gap : 0);
    return [x + dx * reach, y + dy * reach];
};

const pointsBetween = (from, to, curved) => {
    const [a, b] = [from.middle, to.middle];
    const bend = curved ? curveBend(a, b) : null;
    for (const withGap of [true, false]) {
        const start = leaveAt(from, bend || b, withGap);
        const end = leaveAt(to, bend || a, withGap);
        if ((end[0] - start[0]) * (b[0] - a[0]) + (end[1] - start[1]) * (b[1] - a[1]) > 0) return [start, end];
    }
    return [a, b]; // they overlap
};

const isSame = (points, others) =>
    points.length === others.length && points.every(([x, y], i) => x === others[i][0] && y === others[i][1]);

// The connector with its `points` for where `from` and `to` are now, or the same object when nothing changed. Null when
// one of them is gone.
export const placeConnector = (connector, from, to) => {
    if (!from || !to) return null;
    const points = pointsBetween(endAt(from), endAt(to), connector.curved).map((point) => point.map(toCoordinate));
    return isSame(connector.points, points) ? connector : { ...connector, points };
};
export const placeToPointer = (connector, from, pointer) => ({
    ...connector,
    points: pointsBetween(endAt(from), pointerEnd(pointer), connector.curved),
});

// The same array when nothing changed. A connector whose object was deleted here before the server knew is left out.
export const placeConnectors = (strokes) => {
    if (!strokes.some(({ type }) => isConnector(type))) return strokes;
    const byId = new Map(strokes.map((stroke) => [stroke.id, stroke]));
    let isChanged = false;
    const placed = strokes.map((stroke) => {
        if (!isConnector(stroke.type)) return stroke;
        const next = placeConnector(stroke, byId.get(stroke.from), byId.get(stroke.to));
        if (next !== stroke) isChanged = true;
        return next;
    });
    return isChanged ? placed.filter(Boolean) : strokes;
};

// What a connector would be attached to here. Shapes count as a whole, also when they are empty inside; of several the
// smallest, so something in a large frame can be reached.
export const connectableAt = (strokes, [x, y], reach) => {
    let found = null;
    let smallest = Infinity;
    strokes.forEach((stroke) => {
        if (!canConnect(stroke)) return;
        const { left, top, right, bottom } = areaOf([stroke], false);
        if (x < left - reach || x > right + reach || y < top - reach || y > bottom + reach) return;
        const size = (right - left) * (bottom - top);
        if (size > smallest) return;
        found = stroke;
        smallest = size;
    });
    return found;
};
