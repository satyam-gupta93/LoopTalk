// The kinds of pen. A pen line says which one it was drawn with in `pen`; lines from before there were several look like a
// ballpoint's. `sizes` are the thin, medium and thick of the toolbar, and `min` and `max` the ends of the slider, all in
// board units. The server knows the same types and refuses anything wider than 40 (backend/src/utils/whiteboard.js).
export const PENS = [
    { type: "pencil", label: "Pencil", sizes: [3, 5, 10], min: 2, max: 20 },
    { type: "ballpoint", label: "Ballpoint", sizes: [4, 8, 16], min: 2, max: 24 },
    { type: "marker", label: "Marker", sizes: [14, 22, 36], min: 10, max: 40 },
    { type: "highlighter", label: "Highlighter", sizes: [18, 28, 40], min: 12, max: 40 },
    { type: "fountain", label: "Fountain", sizes: [6, 10, 18], min: 3, max: 30 },
    { type: "crayon", label: "Crayon", sizes: [10, 18, 32], min: 6, max: 40 },
    { type: "fineliner", label: "Fineliner", sizes: [1.5, 2.5, 4], min: 1, max: 6 },
];
export const DEFAULT_PEN = "ballpoint";
export const penInfo = (type) => PENS.find((pen) => pen.type === type);

// A fountain pen's line has `widths`: how wide it is at each point, as a share of its full width. They are saved with it,
// because the points don't say how fast it was drawn.
export const FIRST_WIDTH = 0.7;
const NARROWEST = 0.28;
const SLOW = 0.15; // screen pixels per millisecond
const FAST = 2.2;
const SMOOTHING_PX = 25;
// The width at the next point, `distance` screen pixels and `time` milliseconds after the one before.
export const nextWidth = (before, distance, time) => {
    const speed = distance / Math.max(time, 1);
    const haste = Math.min(Math.max((speed - SLOW) / (FAST - SLOW), 0), 1);
    const wanted = 1 - haste * (1 - NARROWEST);
    const width = before + (wanted - before) * (1 - Math.exp(-distance / SMOOTHING_PX));
    return Math.round(width * 100) / 100;
};

const HIGHLIGHTER_ALPHA = 0.4;

// The grain of pencils and crayons is a tile that repeats across the board. It stays where it is when zooming, and it isn't
// really random, so everyone sees the same. Each layer covers a share of the line's width; the outer one lets more of the
// paper through, which makes the edges rough.
const TILE_SIZE = 256;
const GRAINS = {
    pencil: { scale: 0.5, clump: 2, layers: [{ share: 1, cover: 0.5 }, { share: 0.6, cover: 0.72 }], strongest: 0.85 },
    crayon: { scale: 0.75, clump: 4, layers: [{ share: 1, cover: 0.52 }, { share: 0.78, cover: 0.76 }], strongest: 0.95 },
};
const MAX_GRAINS = 60;
const grains = new Map(); // patterns by pen, layer and colour, the last one used at the end

// Numbers between 0 and 1, the same ones every time.
const randomFrom = (seed) => {
    let state = seed;
    return () => {
        state = (state * 48271) % 2147483647;
        return state / 2147483647;
    };
};
// Spots of about `clump` pixels that go on seamlessly from one tile to the next.
const spots = (random, clump) => {
    const count = TILE_SIZE / clump;
    const heights = Array.from({ length: count * count }, random);
    const at = (column, row) => heights[(row % count) * count + (column % count)];
    return (x, y) => {
        const [column, row] = [Math.floor(x / clump), Math.floor(y / clump)];
        const [right, down] = [x / clump - column, y / clump - row];
        const top = at(column, row) * (1 - right) + at(column + 1, row) * right;
        const bottom = at(column, row + 1) * (1 - right) + at(column + 1, row + 1) * right;
        return top * (1 - down) + bottom * down;
    };
};
// Kept in normal memory, because a canvas that isn't on the graphics card would fetch it from there for every line.
const makeCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    return [canvas, canvas.getContext("2d", { willReadFrequently: true })];
};
// Where the ink goes, in black. It takes a while, so it is only made once.
const makeMask = (pen, { cover }) => {
    const { clump, strongest } = GRAINS[pen];
    const random = randomFrom(20241);
    const fine = spots(random, clump);
    const coarse = spots(random, clump * 4);
    const [canvas, ctx] = makeCanvas();
    const image = ctx.createImageData(TILE_SIZE, TILE_SIZE);
    for (let i = 0; i < TILE_SIZE * TILE_SIZE; i += 1) {
        const [x, y] = [i % TILE_SIZE, Math.floor(i / TILE_SIZE)];
        const height = fine(x, y) * 0.6 + coarse(x, y) * 0.2 + random() * 0.2;
        // Soft around the edge of a spot, so it doesn't flicker when zooming.
        const ink = Math.min(Math.max((cover - height) * 5 + 0.5, 0), 1);
        image.data[i * 4 + 3] = Math.round(ink * strongest * 255);
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
};
const masks = new Map(); // by layer
const makeTile = (pen, layer, color) => {
    if (!masks.has(layer)) masks.set(layer, makeMask(pen, layer));
    const [canvas, ctx] = makeCanvas();
    ctx.drawImage(masks.get(layer), 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    return canvas;
};
// The pattern itself is kept, because making one for every line is very slow. It works on any canvas.
const grainFor = (ctx, pen, layer, color) => {
    const key = `${pen} ${layer.share} ${color}`;
    let grain = grains.get(key);
    if (!grain) {
        const { scale } = GRAINS[pen];
        grain = ctx.createPattern(makeTile(pen, layer, color), "repeat");
        grain.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]));
    }
    grains.delete(key);
    grains.set(key, grain);
    if (grains.size > MAX_GRAINS) grains.delete(grains.keys().next().value);
    return grain;
};

// Curves through the middle of each pair of points, so fast movements don't look angular. All parts in one go.
const strokeLines = (ctx, parts, width) => {
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    parts.forEach(({ points }) => {
        const [first] = points;
        const last = points[points.length - 1];
        ctx.moveTo(first[0], first[1]);
        for (let i = 1; i < points.length - 1; i += 1) {
            const [x, y] = points[i];
            const [nextX, nextY] = points[i + 1];
            ctx.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
        }
        ctx.lineTo(last[0], last[1]);
    });
    ctx.stroke();
};
const fillDot = (ctx, [x, y], width) => {
    ctx.beginPath();
    ctx.arc(x, y, width / 2, 0, Math.PI * 2);
    ctx.fill();
};

// The same curve as short steps, each with its own width: [x, y, width].
const STEP = 3;
const MAX_STEPS = 8;
const stepsAlong = (points, widths) => {
    const all = points.map(([x, y], i) => [x, y, widths[i]]);
    const middle = (a, b) => a.map((value, axis) => (value + b[axis]) / 2);
    const steps = [all[0]];
    for (let i = 1; i < all.length - 1; i += 1) {
        const [from, bend, to] = [steps[steps.length - 1], all[i], middle(all[i], all[i + 1])];
        const length = Math.hypot(bend[0] - from[0], bend[1] - from[1]) + Math.hypot(to[0] - bend[0], to[1] - bend[1]);
        const count = Math.min(Math.max(Math.ceil(length / STEP), 1), MAX_STEPS);
        for (let n = 1; n <= count; n += 1) {
            const t = n / count;
            steps.push(from.map((value, axis) => (1 - t) ** 2 * value + 2 * t * (1 - t) * bend[axis] + t ** 2 * to[axis]));
        }
    }
    steps.push(all[all.length - 1]);
    return steps;
};
// The outline of a line that gets wider and narrower. Every part goes round the same way, because parts that go round in
// opposite ways would leave holes where they overlap.
const SHARP_TURN = 0.9; // the cosine
const ribbon = (points, widths, fullWidth) => {
    const path = new Path2D();
    const steps = stepsAlong(points, widths).filter(([x, y], i, all) => i === 0 || x !== all[i - 1][0] || y !== all[i - 1][1]);
    const directions = steps.slice(1).map(([x, y], i) => {
        const [dx, dy] = [x - steps[i][0], y - steps[i][1]];
        const length = Math.hypot(dx, dy);
        return [dx / length, dy / length];
    });
    const sides = steps.map(([x, y, width], i) => {
        const before = directions[i - 1] || directions[i];
        const after = directions[i] || directions[i - 1];
        const reach = (width * fullWidth) / 2;
        const isTurn = before && before[0] * after[0] + before[1] * after[1] < SHARP_TURN;
        if (i === 0 || i === steps.length - 1 || isTurn) {
            path.moveTo(x + reach, y);
            path.arc(x, y, reach, 0, Math.PI * 2);
        }
        if (!before) return null;
        const [dx, dy] = isTurn ? after : [before[0] + after[0], before[1] + after[1]];
        const length = Math.hypot(dx, dy);
        const [sideX, sideY] = [(-dy / length) * reach, (dx / length) * reach];
        return [[x + sideX, y + sideY], [x - sideX, y - sideY]];
    });
    for (let i = 1; i < steps.length; i += 1) {
        const corners = [sides[i - 1][0], sides[i][0], sides[i][1], sides[i - 1][1]];
        const turning = corners.reduce((sum, [x, y], n) => {
            const [nextX, nextY] = corners[(n + 1) % 4];
            return sum + x * nextY - nextX * y;
        }, 0);
        if (turning < 0) corners.reverse();
        corners.forEach(([x, y], n) => (n === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
        path.closePath();
    }
    return path;
};
const ribbons = new WeakMap();

// Draws a pen line. `parts` holds the { points, widths } of what is left of it, where it is now. `width` can be more than its
// own when zoomed far out, and `color` can be another one on a dark background.
export const drawPenLine = (ctx, stroke, parts, width, color, dark) => {
    const { pen, widths } = stroke;
    if (parts.length === 0) return;
    const drawAll = (paint, lineWidth) => {
        ctx.fillStyle = paint;
        ctx.strokeStyle = paint;
        if (parts[0].points.length === 1) fillDot(ctx, parts[0].points[0], lineWidth);
        else strokeLines(ctx, parts, lineWidth);
    };
    if (pen === "highlighter") {
        // In one go, so it isn't darker where it crosses itself, only where it crosses another line. What is under it
        // stays readable, because this only makes things darker, or lighter on a dark background.
        ctx.save();
        ctx.globalAlpha = HIGHLIGHTER_ALPHA;
        ctx.globalCompositeOperation = dark ? "screen" : "multiply";
        drawAll(color, width);
        ctx.restore();
    } else if (GRAINS[pen]) {
        GRAINS[pen].layers.forEach((layer) => drawAll(grainFor(ctx, pen, layer, color), width * layer.share));
    } else if (widths && width === stroke.width) {
        // Otherwise it is too thin to see that it gets wider and narrower.
        ctx.fillStyle = color;
        parts.forEach((part) => {
            if (!ribbons.has(part)) ribbons.set(part, ribbon(part.points, part.widths, width));
            ctx.fill(ribbons.get(part));
        });
    } else {
        drawAll(color, width);
    }
};
