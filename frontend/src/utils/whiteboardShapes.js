// Task 24.6 — Everything on the board has a `type` and `points`. A pen line has as many points as it needs. A shape has
// two: opposite corners of its box, or where a line or arrow starts and ends. A sticky note has two corners as well, and a
// text box one point (whiteboardText.js). A connector's two points are worked out here (whiteboardConnectors.js). The
// server knows the same types (backend/src/utils/whiteboard.js).
export const SHAPES = [
    { type: "rectangle", label: "Rectangle" },
    { type: "circle", label: "Circle" },
    { type: "triangle", label: "Triangle" },
    { type: "line", label: "Line" },
    { type: "arrow", label: "Arrow" },
    { type: "curved-arrow", label: "Curved arrow" },
];
// Task 24.10 — The ways to connect two things.
export const CONNECTORS = [
    { curved: false, arrow: true, label: "Straight connector with arrow" },
    { curved: true, arrow: true, label: "Curved connector with arrow" },
    { curved: false, arrow: false, label: "Straight connector" },
    { curved: true, arrow: false, label: "Curved connector" },
];
const SHAPE_TYPES = new Set(SHAPES.map(({ type }) => type));
const LINE_TYPES = new Set(["line", "arrow", "curved-arrow"]);
export const isShape = (type) => SHAPE_TYPES.has(type);
export const isLineShape = (type) => LINE_TYPES.has(type);
export const isNote = (type) => type === "note";
export const isText = (type) => type === "text";
// What people can write in.
export const hasText = (type) => isNote(type) || isText(type);
export const isConnector = (type) => type === "connector";
export const isPen = (type) => !isShape(type) && !hasText(type) && !isConnector(type);
// What a connector can be attached to. A text box that is still empty may be gone in a moment.
export const canConnect = ({ type, text }) =>
    isNote(type) || (isText(type) && text.trim() !== "") || (isShape(type) && !isLineShape(type));

const CIRCLE_STEPS = 64;
const CURVE_STEPS = 64;
const CURVE_BEND = 0.4;
const ARROW_HEAD_ANGLE = Math.PI / 6;
// An equilateral triangle, as a share of its width.
const TRIANGLE_HEIGHT = Math.sqrt(3) / 2;

const steps = (count, at) => Array.from({ length: count + 1 }, (_, i) => at(i / count));

const arrowHead = (from, tip, width, length) => {
    const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
    const size = Math.min(Math.max(width * 4, 16), length / 2);
    const side = (turn) => [tip[0] - size * Math.cos(angle + turn), tip[1] - size * Math.sin(angle + turn)];
    return [side(-ARROW_HEAD_ANGLE), tip, side(ARROW_HEAD_ANGLE)];
};

// The point a curved line is pulled towards.
export const curveBend = ([ax, ay], [bx, by]) => [
    (ax + bx) / 2 + (by - ay) * CURVE_BEND,
    (ay + by) / 2 - (bx - ax) * CURVE_BEND,
];
const curve = (start, bend, end) =>
    steps(CURVE_STEPS, (t) =>
        [0, 1].map((axis) => (1 - t) ** 2 * start[axis] + 2 * t * (1 - t) * bend[axis] + t ** 2 * end[axis])
    );

// The lines a shape, a connector or the edge of a note is made of, each a list of points. Used to draw it, to find its
// size and to erase it.
export const shapeLines = ({ type, width, points: [start, end], curved, arrow }) => {
    const [ax, ay] = start;
    const [bx, by] = end;
    const length = Math.hypot(bx - ax, by - ay);
    const middle = [(ax + bx) / 2, (ay + by) / 2];
    switch (type) {
        case "rectangle":
        case "note":
            return [[start, [bx, ay], end, [ax, by], start]];
        case "circle":
            return [
                steps(CIRCLE_STEPS, (t) => [
                    middle[0] + (Math.abs(bx - ax) / 2) * Math.cos(t * Math.PI * 2),
                    middle[1] + (Math.abs(by - ay) / 2) * Math.sin(t * Math.PI * 2),
                ]),
            ];
        case "triangle": {
            // Points up, whichever way it was dragged.
            const top = [middle[0], Math.min(ay, by)];
            const bottom = Math.max(ay, by);
            return [[top, [bx, bottom], [ax, bottom], top]];
        }
        case "arrow":
            return [[start, end], arrowHead(start, end, width, length)];
        case "curved-arrow": {
            const bend = curveBend(start, end);
            return [curve(start, bend, end), arrowHead(bend, end, width, length)];
        }
        case "connector": {
            const bend = curved ? curveBend(start, end) : null;
            const line = bend ? curve(start, bend, end) : [start, end];
            return arrow ? [line, arrowHead(bend || start, end, width, length)] : [line];
        }
        default:
            return [[start, end]];
    }
};

// Where the shape ends while Shift is held: equal sides, or a line at a multiple of 45°. It gets smaller rather than
// uneven when it would pass the edge of the board.
export const shapeEndWithShift = (type, [ax, ay], [x, y], limit) => {
    let dx = x - ax;
    let dy = y - ay;
    if (LINE_TYPES.has(type)) {
        const length = Math.hypot(dx, dy);
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        dx = Math.round(length * Math.cos(angle) * 10) / 10;
        dy = Math.round(length * Math.sin(angle) * 10) / 10;
    } else {
        const ratio = type === "triangle" ? TRIANGLE_HEIGHT : 1;
        const size = Math.max(Math.abs(dx), Math.abs(dy) / ratio);
        dx = dx < 0 ? -size : size;
        dy = (dy < 0 ? -size : size) * ratio;
    }
    const room = (from, distance) => (distance === 0 ? 1 : (limit - Math.sign(distance) * from) / Math.abs(distance));
    const fit = Math.min(1, room(ax, dx), room(ay, dy));
    return [ax + dx * fit, ay + dy * fit];
};
