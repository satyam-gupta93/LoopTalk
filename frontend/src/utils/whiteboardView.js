import { BOARD_LIMIT } from "./whiteboardDraw.js";

// Task 24.4 — A person's own view of the board: the board point in the middle of their screen, and how many screen
// pixels one board unit takes. Using the middle keeps it in place when the panel changes size. `size` is in pixels.
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const FIT_MARGIN_PX = 24;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Nobody can move so far away that the board is out of sight.
const viewAt = (x, y, zoom) => ({ x: clamp(x, -BOARD_LIMIT, BOARD_LIMIT), y: clamp(y, -BOARD_LIMIT, BOARD_LIMIT), zoom });

export const toBoardPoint = (view, size, [px, py]) => [
    view.x + (px - size.width / 2) / view.zoom,
    view.y + (py - size.height / 2) / view.zoom,
];

export const panBy = (view, dx, dy) => viewAt(view.x - dx / view.zoom, view.y - dy / view.zoom, view.zoom);

// Zooms so that the board point at `from` on the screen ends up at `to`.
export const zoomTo = (view, size, zoom, from = [size.width / 2, size.height / 2], to = from) => {
    // Fitting a very wide drawing can go below the minimum; zooming never goes further out from there.
    const next = clamp(zoom, Math.min(view.zoom, MIN_ZOOM), MAX_ZOOM);
    const [x, y] = toBoardPoint(view, size, from);
    return viewAt(x - (to[0] - size.width / 2) / next, y - (to[1] - size.height / 2) / next, next);
};

// The next step up (1) or down (-1). The small margin stops rounding from repeating the same step.
export const nextZoom = (zoom, direction) =>
    direction > 0
        ? ZOOM_STEPS.find((step) => step > zoom * 1.01) ?? MAX_ZOOM
        : ZOOM_STEPS.findLast((step) => step < zoom * 0.99) ?? zoom;

// What someone else sees, on this screen: all of it, as large as possible. `view` also has the size of their board.
export const sharedView = ({ x, y, zoom, width, height }, size) =>
    viewAt(x, y, Math.min(zoom * Math.min(size.width / width, size.height / height), MAX_ZOOM));

// Moves to an area without zooming in, and only zooms out if it doesn't fit.
export const goToArea = (view, size, area) => {
    const fitted = fitArea(area, size);
    return { ...fitted, zoom: Math.min(view.zoom, fitted.zoom) };
};

// On which side of the screen an area lies, or null when at least a part of it can be seen.
export const sideOf = (view, size, area) => {
    const [left, top] = toBoardPoint(view, size, [0, 0]);
    const [right, bottom] = toBoardPoint(view, size, [size.width, size.height]);
    const distances = { up: top - area.bottom, down: area.top - bottom, left: left - area.right, right: area.left - right };
    const [side, distance] = Object.entries(distances).reduce((most, entry) => (entry[1] > most[1] ? entry : most));
    return distance > 0 ? side : null;
};

// Shows the whole area in the middle of the screen, never larger than 100%.
export const fitArea = ({ left, top, right, bottom }, size) => {
    const zoom = Math.min(
        1,
        Math.max(size.width - FIT_MARGIN_PX * 2, 1) / Math.max(right - left, 1),
        Math.max(size.height - FIT_MARGIN_PX * 2, 1) / Math.max(bottom - top, 1)
    );
    return viewAt((left + right) / 2, (top + bottom) / 2, zoom);
};
