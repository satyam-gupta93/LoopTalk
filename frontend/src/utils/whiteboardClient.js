import { BOARD_LIMIT, areaOf, isInArea, toCoordinate } from "./whiteboardDraw.js";
import { connectableAt, placeConnector, placeConnectors, placeToPointer } from "./whiteboardConnectors.js";
import { BLACK_INK, DEFAULT_BACKGROUND, DEFAULT_PATTERN } from "./whiteboardBackground.js";
import { cursorFor, describeSelection, itemsInBox, moveBy, moveEnd, resizeBy, resizeSide, targetAt } from "./whiteboardSelection.js";
import { ERASERS, cutLine, eraserBox, eraserInfo, isErased, isInLasso, sweptArea } from "./whiteboardEraser.js";
import createFollowing from "./whiteboardFollow.js";
import { isAllErased, joinGaps } from "./whiteboardGaps.js";
import { NOTE_COLORS } from "./whiteboardNotes.js";
import { DEFAULT_PEN, FIRST_WIDTH, PENS, nextWidth } from "./whiteboardPens.js";
import { hasText, isConnector, isNote, isPen, isShape, isText, shapeEndWithShift } from "./whiteboardShapes.js";
import { FONT_SIZES, LINE_HEIGHT, TEXT_LIMITS, cleanText, layoutTextBox, textBoxAt } from "./whiteboardText.js";

// The server refuses longer strokes, so a very long line continues as a new one.
const MAX_POINTS = 500;
const MIN_POINT_DISTANCE_PX = 1.5;
// A shape smaller than this on the screen was a click or a slip.
const MIN_SHAPE_SIZE_PX = 6;
const PREVIEW_DELAY_MS = 60;
const PREVIEW_EXPIRES_MS = 5000;
const ERASE_DELAY_MS = 60;
const LASSO_POINT_DISTANCE_PX = 3;
// Selected things only start moving after this, so a click doesn't shift them.
const DRAG_START_PX = 3;
// Arrow key presses less than this apart are undone together.
const NUDGE_PAUSE_MS = 1000;
const NUDGE_DELAY_MS = 150;
const DUPLICATE_OFFSET_PX = 24;
// Task 24.8 — A new note has this size on the board, unless that would be too small or too large to type in on this
// screen.
const NOTE_SIZE = 200;
const NOTE_MIN_PX = 120;
const NOTE_MAX_PX = 240;
// Task 24.9 — New text gets a larger font size than the chosen one if that would be smaller than this on the screen.
const TEXT_MIN_PX = 12;
const TEXT_DELAY_MS = 250;
// Pressing the same note or text box twice within this time opens it.
const DOUBLE_PRESS_MS = 400;
// Task 24.10 — How far outside something a connector may be started or dropped.
const CONNECT_REACH_PX = 8;
const HOW_TO_CONNECT = "Drag from one shape, note or text to another to connect them.";
// A custom colour changes all the time while it is being chosen, so selected text gets it at most this often.
const CUSTOM_COLOR_DELAY_MS = 150;
const CUSTOM_COLORS_KEPT = 6;
const RETRY_DELAY_MS = 1000;
const ACK_TIMEOUT_MS = 8000;
// What can be changed about something that is already on the board, and which of those are only about how it looks.
const LOOK = ["color", "fontSize", "bold", "align"];
const CHANGEABLE = ["points", "place", "boxWidth", ...LOOK];
const GENERIC_ERROR = "Something went wrong. Please try again.";

export const PEN_COLORS = [
    { value: BLACK_INK, label: "Black" },
    { value: "#d93025", label: "Red" },
    { value: "#1a73e8", label: "Blue" },
    { value: "#188038", label: "Green" },
    { value: "#f29900", label: "Orange" },
    { value: "#9334e6", label: "Purple" },
];
// Light, normal and dark, in the popup next to those.
export const MORE_COLORS = [
    { value: "#bdc1c6", label: "Light grey" },
    { value: "#ff8bcb", label: "Light pink" },
    { value: "#fdd663", label: "Yellow" },
    { value: "#81c995", label: "Light green" },
    { value: "#8ab4f8", label: "Light blue" },
    { value: "#c58af9", label: "Lavender" },
    { value: "#80868b", label: "Grey" },
    { value: "#e52592", label: "Pink" },
    { value: "#a1662f", label: "Brown" },
    { value: "#129eaf", label: "Teal" },
    { value: "#00a3ff", label: "Sky blue" },
    { value: "#5c5ce0", label: "Indigo" },
    { value: "#5f6368", label: "Dark grey" },
    { value: "#8c1d18", label: "Dark red" },
    { value: "#5d3a1a", label: "Dark brown" },
    { value: "#0d652d", label: "Dark green" },
    { value: "#174ea6", label: "Dark blue" },
    { value: "#681da8", label: "Dark purple" },
];
// For shapes and connectors. Every kind of pen has its own (whiteboardPens.js).
export const SHAPE_WIDTHS = [
    { value: 4, label: "Thin" },
    { value: 8, label: "Medium" },
    { value: 16, label: "Thick" },
];

// Task 24.1 — This device's copy of the shared whiteboard. Our own lines show at once and are added when the server
// accepts them. Kept outside React so drawing doesn't re-render the whole call.
export default function createWhiteboardClient(getSocket) {
    let id = null;
    let ready = false; // false until we have the server's board
    let strokes = []; // the server's strokes in its order; added to, or replaced by a new array when any change or go
    const waiting = new Map(); // our finished strokes the server hasn't accepted yet, by id
    // Our connectors that went while they were waiting, because someone removed what they join, by id. If that was put back
    // in time, the server still accepts them.
    const detached = new Map();
    const previews = new Map(); // lines others are drawing right now, by their socket id
    let current = null; // the line or shape we are drawing
    let previewedPoints = 0;
    let lastPointAt = null; // when the last point of our line was added
    let pointDistance = MIN_POINT_DISTANCE_PX; // how far apart its points have to be on the screen
    let previewTimer = null;
    let eraser = null; // { at, cuts, shape, half: [width, height] } while erasing
    let eraseQueue = []; // ids of strokes erased here that the server hasn't been told about yet
    let eraseTimer = null;
    let eraseChangeId = null; // everything erased in one go is undone together
    // Parts of lines erased here that the server hasn't confirmed yet: { gaps, gone, sent }, with the parts by stroke id and
    // the ids of lines nothing is left of. Only the last one may still have to be sent.
    let cuts = [];
    let lasso = null; // the points of the loop being drawn with the lasso eraser
    // Task 24.7 — What is being dragged with the select tool, and the changes the server hasn't answered yet: until it
    // does, what others did to the same properties came before ours, so it is skipped. { property: number } by stroke id.
    let drag = null; // { kind: "move" | "handle" | "box", from, strokes, changed, ... }
    let nudge = null; // { changeId, ids, at, timer } while the arrow keys are used
    const pending = new Map();
    let changeNumber = 0;
    const pendingBackground = new Map(); // the same for "background" and "pattern": the number of our last change
    // Task 24.8 — Who else is writing in which note or text box, { socketId, name } by stroke id. And the ones being written
    // here: the open one, and closed ones the server hasn't confirmed yet. { id, text, saved, changeId, open, timer } by
    // stroke id.
    const editors = new Map();
    const edits = new Map();
    let placing = null; // where a new note or text box goes when the pointer is lifted
    let lastPress = null; // { lineId, at }
    let look = { key: "", value: {} }; // see `getLook`
    let lifted = { key: null }; // the strokes without the ones shown on top, see `liftOff`
    let index = {}; // the strokes by id, see `findStroke`
    let connecting = null; // { from, to, at } while a connector is being drawn; `to` is null when it isn't over anything
    let choosing = null; // { ids, changeId, before, color, timer } for the custom colour that is being chosen
    let syncNumber = 0;
    let view = null; // Task 24.4 — this person's own view (whiteboardView.js); null until the panel has opened
    let state = {
        loaded: false,
        error: "",
        background: DEFAULT_BACKGROUND, // everyone's, like the pattern
        pattern: DEFAULT_PATTERN,
        tool: "pen",
        color: PEN_COLORS[0].value,
        width: SHAPE_WIDTHS[0].value, // for new shapes and connectors
        pen: DEFAULT_PEN,
        penWidths: Object.fromEntries(PENS.map(({ type, sizes }) => [type, type === DEFAULT_PEN ? sizes[0] : sizes[1]])),
        customColors: [], // the last ones chosen here, newest first
        selection: [], // `lineId`s; only this person sees it
        noteColor: NOTE_COLORS[0].value,
        connectorLook: { curved: false, arrow: true }, // for new connectors
        eraser: ERASERS[0].type,
        // Every kind of eraser has its own; the lasso has neither.
        eraserSizes: Object.fromEntries(ERASERS.map(({ type, size }) => [type, size])),
        eraserShapes: Object.fromEntries(ERASERS.map(({ type, shapes }) => [type, shapes[0]])),
        textLook: { fontSize: 24, bold: false, align: "left" }, // for new text; its colour is the pen's
        editing: null, // { id, text } of the note or text box that is open here
    };
    const listeners = new Set();

    const notify = () => listeners.forEach((listener) => listener());
    const update = (patch) => {
        state = { ...state, ...patch };
        notify();
    };
    const isConnected = () => Boolean(getSocket()?.connected);
    const zoom = () => view?.zoom || 1;
    const showView = (next) => {
        view = next;
        notify();
        follow.viewChanged();
    };
    const follow = createFollowing({ getSocket, getView: () => view, showView, notify });
    const findStroke = (strokeId) => {
        if (index.source !== strokes || index.length !== strokes.length) {
            index = { source: strokes, length: strokes.length, byId: new Map(strokes.map((stroke) => [stroke.id, stroke])) };
        }
        return waiting.get(strokeId) || index.byId.get(strokeId);
    };
    const addToEnd = (stroke) => {
        const placed = isConnector(stroke.type) ? placeConnector(stroke, findStroke(stroke.from), findStroke(stroke.to)) : stroke;
        if (placed) strokes.push(placed);
    };

    const send = (stroke) => {
        if (!ready || !isConnected() || !waiting.has(stroke.id)) return;
        getSocket().timeout(ACK_TIMEOUT_MS).emit("draw-stroke", { ...stroke, boardId: id }, (timedOut, res) => {
            const latest = waiting.get(stroke.id) || (res?.ok && detached.get(stroke.id));
            detached.delete(stroke.id);
            if (!latest) return;
            if (res?.ok) {
                waiting.delete(stroke.id);
                addToEnd({ ...latest, order: res.order });
                notify();
                sendEdit(edits.get(stroke.id));
            } else if (timedOut) {
                if (ready) catchUp();
            } else if (res?.code === "RATE_LIMITED") {
                setTimeout(() => send(stroke), RETRY_DELAY_MS);
            } else if (res?.code === "LINE_REMOVED") {
                waiting.delete(stroke.id);
                forgetMissing();
                notify();
            } else if (res?.code !== "NOT_IN_MEETING") {
                // Not being in the meeting is followed by another join, which sends it again.
                waiting.delete(stroke.id);
                forgetMissing();
                update({ error: res?.message || GENERIC_ERROR });
            }
        });
    };

    const sendPreview = () => {
        previewTimer = null;
        if (!current || !ready || !isConnected()) return;
        const { id: strokeId, lineId, type, pen, color, width, points, widths } = current;
        if (points.length === previewedPoints) return;
        getSocket().emit("preview-stroke", {
            boardId: id,
            id: strokeId,
            lineId,
            type,
            pen,
            color,
            width,
            from: previewedPoints,
            points: points.slice(previewedPoints),
            widths: widths?.slice(previewedPoints),
        });
        previewedPoints = points.length;
    };

    const forgetPreview = (socketId) => {
        clearTimeout(previews.get(socketId)?.timer);
        previews.delete(socketId);
    };

    // The parts of one long line share a `lineId`, so undo and the eraser remove all of it.
    const begin = (properties) => {
        const strokeId = crypto.randomUUID();
        current = { id: strokeId, lineId: strokeId, ...properties };
        previewedPoints = 0;
        lastPointAt = null;
        pointDistance = MIN_POINT_DISTANCE_PX;
    };
    // A highlighter would be darker where two parts of a line meet, so a very long one keeps fewer points instead.
    const thinOut = () => {
        const { points } = current;
        current.points = points.filter((_, i) => i % 2 === 0 || i === points.length - 1);
        pointDistance *= 2;
        previewedPoints = 0; // the others get all of it again
    };
    const isTooSmall = ({ points: [[ax, ay], [bx, by]] }) =>
        Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * zoom() < MIN_SHAPE_SIZE_PX;

    const endStroke = () => {
        clearTimeout(previewTimer);
        previewTimer = null;
        if (!current) return;
        const stroke = current;
        current = null;
        if (!isShape(stroke.type) || !isTooSmall(stroke)) {
            waiting.set(stroke.id, stroke);
            send(stroke);
        }
        notify();
    };

    const addPoint = (rawX, rawY, time) => {
        if (!current) return;
        const x = toCoordinate(rawX);
        const y = toCoordinate(rawY);
        const last = current.points[current.points.length - 1];
        const distance = Math.hypot(x - last[0], y - last[1]) * zoom();
        if (distance < pointDistance) return;
        current.points.push([x, y]);
        if (current.widths) {
            const before = current.widths.at(-1);
            current.widths.push(lastPointAt === null ? before : nextWidth(before, distance, time - lastPointAt));
        }
        if (current.points.length === MAX_POINTS && current.pen === "highlighter") {
            thinOut();
        } else if (current.points.length === MAX_POINTS) {
            const { type, pen, color, width, lineId, widths } = current;
            endStroke();
            begin({ type, pen, color, width, lineId, points: [[x, y]], ...(widths && { widths: widths.slice(-1) }) });
        }
        lastPointAt = time;
        if (!previewTimer) previewTimer = setTimeout(sendPreview, PREVIEW_DELAY_MS);
        notify();
    };

    // Task 24.6 — A shape follows the pointer from where it was started. With Shift it keeps its proportions.
    const stretchTo = (x, y, withShift) => {
        const { type, points: [start] } = current;
        const end = withShift ? shapeEndWithShift(type, start, [x, y], BOARD_LIMIT) : [x, y];
        current = { ...current, points: [start, end.map(toCoordinate)] };
        notify();
    };

    // Task 24.10 — A connector from one thing to another, both by id. It isn't on the board yet.
    const newConnector = (from, to) => {
        const strokeId = crypto.randomUUID();
        const { color, width, connectorLook } = state;
        return { id: strokeId, lineId: strokeId, type: "connector", color, width, points: [], from, to, ...connectorLook };
    };
    const connectTo = (x, y) => {
        const target = connectableAt(strokes, [x, y], CONNECT_REACH_PX / zoom());
        connecting = { ...connecting, at: [x, y], to: target && target.id !== connecting.from ? target.id : null };
        notify();
    };
    const endConnecting = () => {
        if (!connecting) return;
        const { from, to } = connecting;
        connecting = null;
        const connector = to && placeConnector(newConnector(from, to), findStroke(from), findStroke(to));
        if (connector) {
            waiting.set(connector.id, connector);
            send(connector);
        }
        update({ error: connector ? "" : HOW_TO_CONNECT });
    };

    const selected = () => {
        const wanted = new Set(state.selection);
        return wanted.size === 0 ? [] : strokes.filter(({ lineId }) => wanted.has(lineId));
    };
    // Connectors follow what they join, so they aren't moved or resized themselves.
    const selectedMovable = () => selected().filter(({ type }) => !isConnector(type));
    // Strokes that are gone, whoever removed them, are no longer selected, dragged or written in.
    const forgetMissing = () => {
        const ids = new Set(strokes.map((stroke) => stroke.id));
        [pending, editors].forEach((map) => map.forEach((_, strokeId) => ids.has(strokeId) || map.delete(strokeId)));
        edits.forEach((_, strokeId) => ids.has(strokeId) || waiting.has(strokeId) || dropEdit(strokeId));
        if (state.selection.length > 0) {
            const lineIds = new Set(strokes.map((stroke) => stroke.lineId));
            state = { ...state, selection: state.selection.filter((lineId) => lineIds.has(lineId)) };
        }
        if (connecting && !ids.has(connecting.from)) connecting = null;
        if (connecting && !ids.has(connecting.to)) connecting.to = null;
        if (!drag || drag.kind === "box") return;
        drag.strokes = drag.strokes.filter((stroke) => ids.has(stroke.id));
        drag.changed?.forEach((_, strokeId) => ids.has(strokeId) || drag.changed.delete(strokeId));
        if (drag.strokes.length === 0) drag = null;
    };

    // Connectors go together with what they join.
    const removeWhere = (isRemoved) => {
        const removed = new Set([...strokes, ...waiting.values()].filter(isRemoved).map((stroke) => stroke.id));
        const isGone = (stroke) => removed.has(stroke.id) || removed.has(stroke.from) || removed.has(stroke.to);
        waiting.forEach((stroke) => isGone(stroke) && waiting.delete(stroke.id));
        strokes = strokes.some(isGone) ? strokes.filter((stroke) => !isGone(stroke)) : strokes;
        forgetMissing();
        notify();
    };
    const removeIds = (ids = []) => {
        const removed = new Set(ids);
        removeWhere((stroke) => removed.has(stroke.id));
    };

    // Task 24.8 — Only one person at a time writes in something. If it is opened on another device of ours, it closes here.
    const applyEditors = (changes) => {
        changes.forEach(({ id: strokeId, socketId, name }) => {
            if (!socketId) {
                editors.delete(strokeId);
            } else if (socketId !== getSocket()?.id) {
                editors.set(strokeId, { socketId, name });
                dropEdit(strokeId);
            }
        });
        if (changes.length > 0) notify();
    };

    // What others erased from a line and what was erased here add up.
    const withOurCuts = (strokeId, gaps) => joinGaps([...gaps, ...cuts.flatMap((cut) => cut.gaps.get(strokeId) || [])]);

    // Task 24.7 — What a change did to the board: strokes that were removed, added or put back, and moved, resized,
    // recoloured, rewritten or partly erased.
    const applyNews = ({ ids, strokes: added = [], changes = [], editors: changedEditors = [], ...look } = {}) => {
        ["background", "pattern"].forEach((name) => {
            if (look[name] && !pendingBackground.has(name)) update({ [name]: look[name] });
        });
        if (ids?.length > 0) {
            const connectors = [...waiting.values()].filter(({ type }) => isConnector(type));
            removeIds(ids);
            connectors.forEach((stroke) => waiting.has(stroke.id) || detached.set(stroke.id, stroke));
        }
        applyEditors(changedEditors);
        // Undo and redo can change a text that is open here. What was typed since the last time it was saved still counts.
        changes.forEach(({ id: strokeId, text }) => {
            const edit = edits.get(strokeId);
            if (!edit || text === undefined) return;
            if (edit.text === edit.saved) {
                edit.text = text;
                if (edit.open) state = { ...state, editing: { id: strokeId, text } };
            }
            edit.saved = text;
        });
        const known = new Set(strokes.map((stroke) => stroke.id));
        const fresh = added.filter((stroke) => !known.has(stroke.id));
        const isSame = (a = [], b) => a.length === b.length && a.every((gap, i) => gap[0] === b[i][0] && gap[1] === b[i][1]);
        const changed = new Map(
            changes.map((change) => {
                const ours = pending.get(change.id) || {};
                const news = Object.fromEntries(Object.entries(change).filter(([name]) => !(name in ours)));
                if (news.gaps) news.gaps = withOurCuts(change.id, news.gaps);
                // Usually the answer to what was erased here, which shows already.
                if (news.gaps && isSame(findStroke(change.id)?.gaps, news.gaps)) delete news.gaps;
                return [change.id, news];
            }).filter(([, news]) => Object.keys(news).length > 1)
        );
        if (fresh.length === 0 && changed.size === 0) return;
        // Something being dragged stays where it is, but does get its new look and text.
        if (drag && drag.kind !== "box") {
            const { strokes: dragged, changed: moved } = drag;
            const withLook = (stroke) => {
                const news = Object.entries(changed.get(stroke.id) || {}).filter(([name]) => name === "text" || name === "gaps" || LOOK.includes(name));
                return news.length === 0 ? stroke : { ...stroke, ...Object.fromEntries(news) };
            };
            drag.strokes = dragged.map(withLook);
            moved?.forEach((stroke, strokeId) => moved.set(strokeId, withLook(stroke)));
        }
        strokes = placeConnectors(
            [...strokes.map((stroke) => (changed.has(stroke.id) ? { ...stroke, ...changed.get(stroke.id) } : stroke)), ...fresh]
                .sort((a, b) => a.order - b.order)
        );
        notify();
    };

    // Task 24.2 — Erase, undo and clear need the server's answer, so they aren't kept for later like lines are.
    const canChange = () => {
        if (ready && isConnected()) return true;
        update({ error: "You're offline. Please try again once you're reconnected." });
        return false;
    };
    const sendChange = (event, payload, onDone) => {
        getSocket().timeout(ACK_TIMEOUT_MS).emit(event, { boardId: id, ...payload }, (timedOut, res) => {
            if (res?.ok) {
                onDone(res);
                return;
            }
            if (!timedOut) update({ error: res?.message || GENERIC_ERROR });
            // Lines already hidden here may still be on the board.
            if (ready) catchUp();
        });
    };

    const sendCuts = () => {
        const cut = cuts.at(-1);
        if (!cut || cut.sent) return;
        cut.sent = true;
        const payload = { strokes: [...cut.gaps].map(([strokeId, gaps]) => ({ id: strokeId, gaps })), changeId: eraseChangeId };
        sendChange("cut-strokes", payload, (res) => {
            cuts = cuts.filter((other) => other !== cut);
            applyNews(res);
            const changes = res.changes || [];
            // Someone brought part of it back just before, so there is something left after all.
            if (changes.some(({ id: strokeId }) => cut.gone.has(strokeId))) catchUp();
            // The server hadn't got this line yet, so nothing was erased from it.
            const known = new Set([...(res.ids || []), ...changes.map(({ id: strokeId }) => strokeId)]);
            cut.gaps.forEach((_, strokeId) => !known.has(strokeId) && forgetGaps(strokeId));
        });
    };
    const forgetGaps = (strokeId) => {
        const stroke = waiting.get(strokeId);
        if (!stroke?.gaps) return;
        waiting.set(strokeId, { ...stroke, gaps: undefined });
        notify();
    };
    const sendErased = () => {
        clearTimeout(eraseTimer);
        eraseTimer = null;
        // After a reconnect the whole board is fetched again, so there is nothing to send later.
        if (!ready || !isConnected()) {
            eraseQueue = [];
            return;
        }
        sendCuts();
        const ids = eraseQueue.splice(0);
        if (ids.length > 0) sendChange("erase-strokes", { ids, changeId: eraseChangeId }, applyNews);
    };
    const sendErasedSoon = () => {
        eraseTimer ??= setTimeout(sendErased, ERASE_DELAY_MS);
    };
    const eraseWhole = (touched) => {
        if (touched.length === 0 || !canChange()) return;
        const lineIds = new Set(touched.map((stroke) => stroke.lineId));
        removeWhere((stroke) => lineIds.has(stroke.lineId));
        eraseQueue.push(...touched.map((stroke) => stroke.id));
        sendErasedSoon();
    };
    const eraseParts = (touched, from, to) => {
        const results = touched
            .filter(({ type }) => isPen(type))
            .map((stroke) => ({ stroke, result: cutLine(stroke, from, to, eraser) }))
            .filter(({ result }) => result);
        if (results.length === 0 || !canChange()) return;
        if (!cuts.at(-1) || cuts.at(-1).sent) cuts.push({ gaps: new Map(), gone: new Set(), sent: false });
        const ours = cuts.at(-1);
        const changed = new Map();
        results.forEach(({ stroke, result: { cut, gaps } }) => {
            ours.gaps.set(stroke.id, joinGaps([...(ours.gaps.get(stroke.id) || []), ...cut]));
            if (isAllErased(stroke.points.length, gaps)) ours.gone.add(stroke.id);
            else changed.set(stroke.id, { ...stroke, gaps });
        });
        waiting.forEach((_, strokeId) => changed.has(strokeId) && waiting.set(strokeId, changed.get(strokeId)));
        strokes = strokes.map((stroke) => changed.get(stroke.id) || stroke);
        if (ours.gone.size > 0) removeIds(ours.gone);
        else notify();
        sendErasedSoon();
    };
    const eraseTo = (x, y) => {
        const from = eraser.at;
        const to = [x, y];
        eraser.at = to;
        const area = sweptArea(from, to, eraser);
        const near = [...strokes, ...waiting.values()].filter((stroke) => isInArea(stroke, area));
        if (eraser.cuts) eraseParts(near, from, to);
        else eraseWhole(near.filter((stroke) => isErased(stroke, from, to, eraser)));
    };

    const stretchLasso = (x, y) => {
        const [lastX, lastY] = lasso.at(-1);
        if (Math.hypot(x - lastX, y - lastY) * zoom() < LASSO_POINT_DISTANCE_PX) return;
        lasso.push([x, y]);
        notify();
    };
    const endLasso = () => {
        if (!lasso) return;
        const outline = lasso;
        lasso = null;
        // Less than a triangle was a click or a slip.
        if (outline.length > 2) {
            eraseWhole([...strokes, ...waiting.values()].filter((stroke) => isInLasso(stroke, outline)));
        }
        notify();
    };

    const pick = (stroke, names) => Object.fromEntries(names.map((name) => [name, stroke[name]]));
    // Strokes that were moved, resized or given another look show at once. Returns the names of the properties that
    // changed, by stroke id. `sendChanged` sends those as they are by then.
    const showChanged = (changed) => {
        changeNumber += 1;
        const byId = new Map(changed.map((stroke) => [stroke.id, stroke]));
        const changedNames = new Map();
        strokes = strokes.map((stroke) => {
            const after = byId.get(stroke.id);
            const names = after ? CHANGEABLE.filter((name) => after[name] !== stroke[name]) : [];
            if (names.length === 0) return stroke;
            changedNames.set(stroke.id, names);
            pending.set(stroke.id, { ...pending.get(stroke.id), ...Object.fromEntries(names.map((name) => [name, changeNumber])) });
            return { ...stroke, ...pick(after, names) };
        });
        strokes = placeConnectors(strokes);
        notify();
        return changedNames;
    };
    const sendChanged = (changedNames, changeId) => {
        if (!ready || !isConnected()) return; // the whole board is fetched again after a reconnect
        const number = changeNumber;
        // Without a line that was put back unmoved before this was sent.
        const changed = strokes.filter((stroke) => changedNames.get(stroke.id)?.every((name) => stroke[name] !== undefined));
        if (changed.length === 0) return;
        const payload = { strokes: changed.map((stroke) => ({ id: stroke.id, ...pick(stroke, changedNames.get(stroke.id)) })), changeId };
        sendChange("change-strokes", payload, () => {
            const missed = [];
            changed.forEach((stroke) => {
                const ours = pending.get(stroke.id) || {};
                const names = changedNames.get(stroke.id);
                // Something that was removed and put back meanwhile lost our change here, but not on the server.
                const lost = names.filter((name) => !(name in ours));
                if (lost.length > 0) missed.push({ id: stroke.id, ...pick(stroke, lost) });
                names.forEach((name) => ours[name] <= number && delete ours[name]);
                if (Object.keys(ours).length === 0) pending.delete(stroke.id);
            });
            if (missed.length > 0) applyNews({ changes: missed });
        });
    };
    const sendNudge = () => {
        clearTimeout(nudge.timer);
        nudge.timer = null;
        sendChanged(nudge.changedNames, nudge.changeId);
    };
    const endNudge = () => {
        if (nudge?.timer) sendNudge();
        nudge = null;
    };

    const setText = (strokeId, text) => {
        const before = findStroke(strokeId);
        if (!before || before.text === text) return;
        const after = { ...before, text };
        if (waiting.has(strokeId)) waiting.set(strokeId, after);
        else strokes = placeConnectors(strokes.map((stroke) => (stroke === before ? after : stroke)));
    };
    // With what has been typed so far.
    const withDraft = (stroke) => (stroke.id === state.editing?.id ? { ...stroke, text: state.editing.text } : stroke);
    // Where a connector runs while what it joins is being dragged or written in.
    const placeNow = (connector) => {
        const [from, to] = [connector.from, connector.to].map(
            (strokeId) => drag?.changed?.get(strokeId) || (findStroke(strokeId) && withDraft(findStroke(strokeId)))
        );
        return placeConnector(connector, from, to) || connector;
    };
    // Forgets unsent text, e.g. because the note or text box is gone.
    function dropEdit(strokeId) {
        clearTimeout(edits.get(strokeId)?.timer);
        edits.delete(strokeId);
        if (state.editing?.id === strokeId) update({ editing: null });
    }
    // Task 24.8 — Takes the note or text box, saves what was written since the last time, and lets go of it once it is
    // closed. What can't be sent now follows when it is on the server's board or the connection is back.
    function sendEdit(edit) {
        if (!edit) return;
        clearTimeout(edit.timer);
        edit.timer = null;
        const { id: strokeId, text, saved, changeId, open } = edit;
        if (waiting.has(strokeId) || !ready || !isConnected()) return;
        const payload = { boardId: id, id: strokeId, changeId, done: !open, ...(text !== saved && { text }) };
        getSocket().timeout(ACK_TIMEOUT_MS).emit("edit-text", payload, (timedOut, res) => {
            // The text also counts when it was removed and put back meanwhile, which closed it here.
            if (res?.ok && text !== saved && !edits.has(strokeId)) applyNews({ changes: [{ id: strokeId, text }] });
            if (res?.ok) applyNews(res); // an empty text box is taken away
            if (edits.get(strokeId) !== edit) {
                // Older news that someone else was writing here closed it meanwhile, so the server lets go of it too.
                if (res?.ok && open && !edits.has(strokeId)) {
                    getSocket().emit("edit-text", { boardId: id, id: strokeId, changeId, done: true }, (answer) => answer?.ok && applyNews(answer));
                }
                return;
            }
            if (res?.ok) {
                if (text !== saved) edit.saved = text;
                if (open) return;
                edits.delete(strokeId);
                setText(strokeId, edit.text);
                notify();
            } else if (timedOut) {
                if (ready) catchUp();
            } else if (res?.code === "RATE_LIMITED") {
                edit.timer = setTimeout(() => sendEdit(edit), RETRY_DELAY_MS);
            } else if (res?.code !== "NOT_IN_MEETING") {
                dropEdit(strokeId);
                const lost = text === saved ? "" : " Your last words weren't saved.";
                update({ error: `${res?.message || GENERIC_ERROR}${lost}` });
                if (ready) catchUp();
            }
        });
    }
    const openEditor = (strokeId, changeId = crypto.randomUUID()) => {
        const { lineId, type, text } = findStroke(strokeId);
        const editor = editors.get(strokeId);
        if (editor) {
            update({ error: `${editor.name} is editing this ${type}.` });
            return;
        }
        if (!waiting.has(strokeId) && !canChange()) return;
        const saved = edits.has(strokeId) ? edits.get(strokeId).saved : text;
        clearTimeout(edits.get(strokeId)?.timer);
        edits.set(strokeId, { id: strokeId, text, saved, changeId, open: true, timer: null });
        update({ tool: "select", selection: [lineId], editing: { id: strokeId, text }, error: "" });
        sendEdit(edits.get(strokeId));
    };
    const closeEditor = () => {
        const edit = edits.get(state.editing?.id);
        if (!edit) return;
        edit.open = false;
        setText(edit.id, edit.text);
        const isGone = isText(findStroke(edit.id).type) && !edit.text.trim();
        update({ editing: null, ...(isGone && { selection: [] }) });
        sendEdit(edit);
    };
    const addWithText = (properties) => {
        const strokeId = crypto.randomUUID();
        const stroke = { id: strokeId, lineId: strokeId, width: 1, text: "", ...properties };
        waiting.set(strokeId, stroke);
        send(stroke);
        // Undone together with its first text.
        openEditor(strokeId, strokeId);
    };
    const addNote = ([x, y]) => {
        const size = Math.min(Math.max(NOTE_SIZE, NOTE_MIN_PX / zoom()), NOTE_MAX_PX / zoom());
        const [left, top] = [x, y].map((middle) => Math.min(Math.max(middle - size / 2, -BOARD_LIMIT), BOARD_LIMIT - size));
        const points = [[left, top], [left + size, top + size]].map((point) => point.map(toCoordinate));
        addWithText({ type: "note", color: state.noteColor, points });
    };
    // Task 24.9 — The first line starts where the board was clicked.
    const addText = ([x, y]) => {
        const { textLook, color } = state;
        const fontSize = FONT_SIZES.find((size) => size >= textLook.fontSize && size * zoom() >= TEXT_MIN_PX) ?? FONT_SIZES.at(-1);
        const points = [[x, y - (fontSize * LINE_HEIGHT) / 2].map(toCoordinate)];
        addWithText({ type: "text", color, points, ...textLook, fontSize, boxWidth: null });
    };

    // Gives strokes another look, also while one of them is open. Returns whether that was possible.
    const restyle = (changed, changeId = crypto.randomUUID()) => {
        endNudge();
        if (changed.length === 0 || !canChange()) return false;
        update({ error: "" });
        const changedNames = showChanged(changed);
        if (changedNames.size > 0) sendChanged(changedNames, changeId);
        return true;
    };
    const selectedTexts = () => selected().filter(({ type }) => isText(type)).map(withDraft);
    // Everything tried while choosing one custom colour is undone together.
    const showCustomColor = () => {
        if (!choosing?.timer) return;
        clearTimeout(choosing.timer);
        choosing.timer = null;
        const { ids, changeId, color } = choosing;
        const texts = strokes.filter(({ id: strokeId }) => ids.has(strokeId)).map(withDraft);
        if (restyle(texts.map((stroke) => ({ ...stroke, color })), changeId)) update({ color });
    };
    // `change` gets each selected text box and returns the changed one.
    const restyleTexts = (textLook, change = (stroke) => ({ ...stroke, ...textLook })) => {
        if (restyle(selectedTexts().map(change))) update({ textLook: { ...state.textLook, ...textLook } });
    };

    const dragTo = (x, y, withShift) => {
        const { kind, from, handle, strokes: before } = drag;
        const moved = [x - from[0], y - from[1]];
        if (!drag.moved && Math.hypot(...moved) * zoom() < DRAG_START_PX) return;
        drag.moved = true;
        if (kind === "box") {
            drag.to = [x, y];
        } else {
            let changed;
            if (kind === "move") changed = moveBy(before, ...moved);
            else if (handle.side !== undefined) changed = [resizeSide(before[0], handle.side, moved[0], zoom())];
            else if (handle.corner) changed = resizeBy(before, handle.corner, moved, withShift, zoom());
            else changed = [moveEnd(before[0], handle.end, [handle.at[0] + moved[0], handle.at[1] + moved[1]], withShift)];
            drag.changed = new Map(changed.map((stroke) => [stroke.id, stroke]));
        }
        notify();
    };
    const openSelected = () => {
        const items = selected();
        if (items.length === 1 && hasText(items[0].type)) openEditor(items[0].id);
    };
    const endDrag = () => {
        if (!drag) return;
        const { kind, moved, from, to, keep, changed, onClick } = drag;
        const press = !moved && onClick?.length === 1 ? { lineId: onClick[0], at: Date.now() } : null;
        const isSecondPress = press?.lineId === lastPress?.lineId && press?.at - lastPress?.at < DOUBLE_PRESS_MS;
        lastPress = isSecondPress ? null : press;
        drag = null;
        if (kind === "box") {
            if (moved) update({ selection: [...new Set([...keep, ...itemsInBox(strokes, from, to)])] });
        } else if (!moved) {
            if (onClick) update({ selection: onClick });
            if (isSecondPress) openSelected();
        } else if (canChange()) {
            sendChanged(showChanged([...changed.values()]), crypto.randomUUID());
        }
        notify();
    };

    // Finishes and sends whatever was going on, so the server gets everything in the order it was done.
    const settle = () => {
        closeEditor();
        connecting = null;
        endStroke();
        endDrag();
        endNudge();
        showCustomColor();
        lasso = null;
        if (eraseTimer) sendErased();
    };

    const showCleared = ({ id: newId } = {}) => {
        id = newId;
        strokes = [];
        cuts = [];
        waiting.clear();
        detached.clear();
        forgetMissing();
        [...previews.keys()].forEach(forgetPreview);
        follow.forgetAll();
        current = null;
        connecting = null;
        notify();
    };

    // Called after every join and reconnect. Lines drawn while the connection was down are kept and sent.
    function catchUp() {
        if (!isConnected()) return;
        ready = false;
        const number = ++syncNumber;
        getSocket().timeout(ACK_TIMEOUT_MS).emit("get-whiteboard", null, (timedOut, res) => {
            if (number !== syncNumber) return;
            if (timedOut || !res?.ok) {
                if (res?.code !== "NOT_IN_MEETING") {
                    setTimeout(() => number === syncNumber && catchUp(), RETRY_DELAY_MS);
                }
                return;
            }
            // Our unsent lines belong to the old board, so they don't go onto a new one.
            detached.clear();
            if (res.id !== id) waiting.clear();
            // Task 24.9 — The server took away a text box that was still empty when the connection dropped. If it is still
            // open or has text by now, it goes back.
            else {
                edits.forEach((edit) => {
                    const stroke = findStroke(edit.id);
                    if (!isText(stroke?.type) || edit.saved.trim() || !(edit.open || edit.text.trim())) return;
                    waiting.set(edit.id, { ...stroke, text: "" });
                });
            }
            id = res.id;
            strokes = placeConnectors(res.strokes);
            strokes.forEach((stroke) => waiting.delete(stroke.id));
            pending.clear();
            cuts = [];
            waiting.forEach((_, strokeId) => forgetGaps(strokeId));
            editors.clear();
            forgetMissing();
            // What was written here and not saved yet is sent again, unless someone else is writing there by now. Otherwise
            // the server's text counts.
            edits.forEach((edit) => {
                const stroke = findStroke(edit.id);
                if (edit.text === edit.saved) edit.text = stroke.text;
                edit.saved = stroke.text;
                if (edit.open) state = { ...state, editing: { id: edit.id, text: edit.text } };
                else setText(edit.id, edit.text);
            });
            ready = true;
            pendingBackground.clear();
            update({ loaded: true, background: res.background || DEFAULT_BACKGROUND, pattern: res.pattern || DEFAULT_PATTERN });
            waiting.forEach(send);
            edits.forEach(sendEdit);
            res.editors
                .filter(({ id: strokeId }) => !edits.has(strokeId))
                .forEach(({ id: strokeId, socketId, name }) => editors.set(strokeId, { socketId, name }));
            notify();
        });
    }

    // The strokes without some of them and their connectors, and those connectors as they run now. Remembered, because the
    // canvas only draws the strokes all again when the array changes.
    const liftOff = (key, hasId) => {
        if (lifted.key !== key || lifted.source !== strokes || lifted.length !== strokes.length) {
            const isAttached = ({ from, to }) => hasId(from) || hasId(to);
            lifted = {
                key,
                source: strokes,
                length: strokes.length,
                rest: strokes.filter((stroke) => !hasId(stroke.id) && !isAttached(stroke)),
                connectors: strokes.filter(isAttached),
            };
        }
        return { rest: lifted.rest, connectors: lifted.connectors.map(placeNow) };
    };

    // A shape or connector stays chosen when its colour or width changes, and so does the text tool with another colour. When
    // text is selected, the colour is for that.
    const setPen = (pen) => {
        showCustomColor();
        const texts = pen.color ? selectedTexts() : [];
        if (texts.length > 0) {
            if (restyle(texts.map((stroke) => ({ ...stroke, ...pen })))) update(pen);
            return;
        }
        settle();
        const { color = state.color, width } = pen;
        const keepsTool = isShape(state.tool) || isConnector(state.tool) || (isText(state.tool) && pen.color);
        const tool = keepsTool ? state.tool : "pen";
        const widths = tool === "pen" ? { penWidths: { ...state.penWidths, [state.pen]: width } } : { width };
        update({ tool, selection: [], color, ...(width && widths) });
    };
    // What a custom colour is for is decided when choosing it starts, because clicking the board to finish can change the
    // selection.
    const startCustomColor = () => {
        showCustomColor();
        const ids = new Set(selectedTexts().map((stroke) => stroke.id));
        choosing = { ids, changeId: crypto.randomUUID(), before: state.customColors, color: null, timer: null };
    };

    return {
        catchUp: () => {
            catchUp();
            follow.rejoined();
        },
        getState: () => state,
        getView: () => view,
        openView: showView,
        // Someone who moves around on their own no longer follows the host.
        setView: (next) => {
            follow.stop();
            showView(next);
        },
        setSize: (size) => {
            follow.setSize(size);
            follow.viewChanged();
        },
        open: follow.open,
        close: follow.close,
        setPresenting: follow.setPresenting,
        getFollowStatus: follow.getStatus,
        followPresenter: follow.start,
        goToHint: follow.goToHint,
        receivePresenter: follow.receivePresenter,
        receiveView: follow.receiveView,
        // `strokes` is a new array whenever any changed or were removed; `live` can change at any time, and holds what is
        // being dragged. Our own line is copied, because it is still growing and its size is remembered per object. The
        // note or text box that is open here has no text, because the box to type in lies on top of it.
        // Task 24.10 — Again for the font that has just loaded, because text can have another size now.
        placeConnectors: () => {
            strokes = placeConnectors(strokes);
        },
        getDrawing: () => {
            const live = [...waiting.values(), ...previews.values(), ...(current ? [{ ...current }] : [])];
            if (connecting) {
                const { from, to, at } = connecting;
                const connector = newConnector(from, to);
                live.push(to ? placeNow(connector) : placeToPointer(connector, findStroke(from), at));
            }
            if (drag?.changed) {
                const { changed } = drag;
                const { rest, connectors } = liftOff(drag, (strokeId) => changed.has(strokeId));
                return { strokes: rest, live: [...changed.values(), ...connectors, ...live] };
            }
            const openId = state.editing?.id;
            const opened = openId && findStroke(openId);
            if (!opened) return { strokes, live };
            const { rest, connectors } = liftOff(openId, (strokeId) => strokeId === openId);
            return {
                strokes: rest,
                live: [...live.filter((stroke) => stroke !== opened), { ...opened, text: "" }, ...connectors],
            };
        },
        // Task 24.8 — What others are writing in, as { name, stroke }.
        getEditors: () =>
            [...editors].flatMap(([strokeId, { name }]) => {
                const stroke = drag?.changed?.get(strokeId) || findStroke(strokeId);
                return stroke ? [{ name, stroke }] : [];
            }),
        getEditedStroke: () => (state.editing && findStroke(state.editing.id)) || null,
        // How the selected notes and text boxes look, for the buttons. Something they don't have in common is "". `note` or
        // `text` is null when none are selected. Connectors can't be copied on their own. The same object until something
        // changes.
        getLook: () => {
            const items = selected();
            const common = (list, name) => (list.every((stroke) => stroke[name] === list[0][name]) ? list[0][name] : "");
            const notes = items.filter(({ type }) => isNote(type));
            const texts = items.filter(({ type }) => isText(type));
            const value = {
                canDuplicate: selectedMovable().length > 0,
                note: notes.length === 0 ? null : { color: common(notes, "color") },
                text: texts.length === 0 ? null : {
                    color: common(texts, "color"),
                    align: common(texts, "align"),
                    bold: texts.every(({ bold }) => bold),
                    canShrink: texts.some(({ fontSize }) => fontSize > FONT_SIZES[0]),
                    canGrow: texts.some(({ fontSize }) => fontSize < FONT_SIZES.at(-1)),
                },
            };
            const key = JSON.stringify(value);
            if (key !== look.key) look = { key, value };
            return look.value;
        },
        // Task 24.7 — What to show around the selection or what is being connected, and the box being dragged; null when there
        // is none of these.
        getSelection: () => {
            if (connecting) {
                const ends = [connecting.from, connecting.to].map(findStroke).filter(Boolean);
                return { boxes: ends.map((stroke) => areaOf([stroke])) };
            }
            const shown = selected().map((stroke) =>
                isConnector(stroke.type) ? placeNow(stroke) : drag?.changed?.get(stroke.id) || withDraft(stroke)
            );
            const selection = describeSelection(shown, zoom());
            if (drag?.kind !== "box" || !drag.to) return selection;
            const { from: [ax, ay], to: [bx, by] } = drag;
            const marquee = { left: Math.min(ax, bx), top: Math.min(ay, by), right: Math.max(ax, bx), bottom: Math.max(ay, by) };
            return { ...selection, marquee };
        },
        getLasso: () => lasso,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        setPen,
        startCustomColor,
        // Called again and again while the colour is being chosen, and by some browsers once more when that is done.
        setCustomColor: (color) => {
            if (!choosing) startCustomColor();
            if (choosing.color === color) return;
            choosing.color = color;
            const others = choosing.before.filter((other) => other !== color);
            update({ customColors: [color, ...others].slice(0, CUSTOM_COLORS_KEPT) });
            if (choosing.ids.size === 0) setPen({ color });
            else choosing.timer ??= setTimeout(showCustomColor, CUSTOM_COLOR_DELAY_MS);
        },
        setTool: (tool) => {
            settle();
            update({ tool, selection: [] });
        },
        setPenType: (pen) => {
            settle();
            update({ tool: "pen", pen, selection: [] });
        },
        // Each of these also takes the eraser.
        setEraser: (type) => {
            settle();
            update({ tool: "eraser", eraser: type, selection: [] });
        },
        setEraserSize: (size) => {
            settle();
            update({ tool: "eraser", eraserSizes: { ...state.eraserSizes, [state.eraser]: size }, selection: [] });
        },
        setEraserShape: (shape) => {
            settle();
            update({ tool: "eraser", eraserShapes: { ...state.eraserShapes, [state.eraser]: shape }, selection: [] });
        },
        setConnector: (connectorLook) => {
            settle();
            update({ tool: "connector", connectorLook, selection: [] });
        },
        // The `background` colour or `pattern` for everyone, or both. They aren't undone with the drawing.
        setBackground: (look) => {
            if (!canChange()) return;
            changeNumber += 1;
            const number = changeNumber;
            const names = Object.keys(look);
            names.forEach((name) => pendingBackground.set(name, number));
            update({ ...look, error: "" });
            sendChange("set-whiteboard-background", look, () => {
                names.forEach((name) => pendingBackground.get(name) === number && pendingBackground.delete(name));
            });
        },
        clearError: () => {
            if (state.error) update({ error: "" });
        },

        startStroke: (x, y) => {
            if (!state.loaded) return;
            follow.stop();
            settle();
            if (hasText(state.tool)) {
                placing = [x, y];
                return;
            }
            if (isConnector(state.tool)) {
                const from = connectableAt(strokes, [x, y], CONNECT_REACH_PX / zoom());
                if (from) connecting = { from: from.id, to: null, at: [x, y] };
                update({ error: from ? "" : HOW_TO_CONNECT });
                return;
            }
            const point = [toCoordinate(x), toCoordinate(y)];
            const { tool, color, width, pen, penWidths } = state;
            if (isShape(tool)) begin({ type: tool, color, width, points: [point, point] });
            else begin({ type: "pen", pen, color, width: penWidths[pen], points: [point], ...(pen === "fountain" && { widths: [FIRST_WIDTH] }) });
            update({ error: "" });
        },
        startErasing: (x, y) => {
            if (!state.loaded) return;
            follow.stop();
            settle();
            update({ error: "" });
            eraseChangeId = crypto.randomUUID();
            const { eraser: type, eraserSizes, eraserShapes } = state;
            if (type === "lasso") {
                lasso = [[x, y]];
                return;
            }
            const half = eraserBox(type, eraserSizes[type]).map((side) => side / 2 / zoom());
            eraser = { at: [x, y], cuts: eraserInfo(type).cuts, shape: eraserShapes[type], half };
            eraseTo(x, y);
        },
        // Task 24.7 — Pressing on something selects it, and dragging then moves everything selected. Pressing on nothing
        // starts a box. Shift adds to the selection or takes away from it. `reach` says how close is close enough.
        startSelecting: (x, y, reach, withShift = false) => {
            if (!state.loaded) return;
            follow.stop();
            settle();
            update({ error: "" });
            const from = [x, y];
            const { selection } = state;
            const target = targetAt(describeSelection(selected(), zoom()), strokes, from, reach);
            if (target?.handle) {
                drag = { kind: "handle", handle: target.handle, from, strokes: selectedMovable() };
            } else if (target?.lineId) {
                const { lineId } = target;
                const isSelected = selection.includes(lineId);
                if (withShift) {
                    update({ selection: isSelected ? selection.filter((other) => other !== lineId) : [...selection, lineId] });
                    return;
                }
                if (!isSelected || selectedMovable().length === 0) update({ selection: [lineId] });
                const movable = selectedMovable();
                if (movable.length > 0) drag = { kind: "move", from, strokes: movable, onClick: [lineId] };
            } else if (target && !withShift && selectedMovable().length > 0) {
                drag = { kind: "move", from, strokes: selectedMovable(), onClick: [] };
            } else {
                if (!withShift) update({ selection: [] });
                drag = { kind: "box", from, keep: withShift ? selection : [] };
            }
        },
        getCursor: (x, y, reach) => {
            const { selection } = state;
            const target = targetAt(describeSelection(selected().map(withDraft), zoom()), strokes, [x, y], reach);
            // A connector only moves along with something else.
            const movesAlong = selectedMovable().length > 0 && (target?.inside || selection.includes(target?.lineId));
            const isFixed = target?.inside || strokes.some(({ lineId, type }) => lineId === target?.lineId && isConnector(type));
            if (isFixed && !movesAlong) return target.inside ? "default" : "pointer";
            return cursorFor(target);
        },
        clearSelection: () => {
            if (state.selection.length > 0) update({ selection: [] });
        },
        // Moves the selection by screen pixels, for the arrow keys.
        nudgeSelection: (dx, dy) => {
            const items = selectedMovable();
            if (items.length === 0 || drag || !canChange()) return;
            const now = Date.now();
            if (nudge && now - nudge.at > NUDGE_PAUSE_MS) settle();
            nudge ??= { changeId: crypto.randomUUID(), timer: null };
            nudge.at = now;
            nudge.changedNames = showChanged(moveBy(items, dx / zoom(), dy / zoom()));
            nudge.timer ??= setTimeout(sendNudge, NUDGE_DELAY_MS);
        },
        // Task 24.8 — Opens the selected note or text box, if it is the only thing selected.
        editSelection: () => {
            settle();
            openSelected();
        },
        writeText: (rawText) => {
            const edit = edits.get(state.editing?.id);
            if (!edit) return;
            edit.text = cleanText(rawText, TEXT_LIMITS[findStroke(edit.id).type]);
            update({ editing: { id: edit.id, text: edit.text } });
            edit.timer ??= setTimeout(() => sendEdit(edit), TEXT_DELAY_MS);
        },
        closeEditor,
        // New notes get the last colour that was chosen, and new text the last look.
        setNoteColor: (color) => {
            const notes = selected().filter(({ type }) => isNote(type));
            if (restyle(notes.map((note) => ({ ...note, color })))) update({ noteColor: color });
        },
        // One step larger (1) or smaller (-1).
        changeFontSize: (direction) => {
            const next = ({ fontSize }) =>
                (direction > 0
                    ? FONT_SIZES.find((size) => size > fontSize)
                    : FONT_SIZES.findLast((size) => size < fontSize)) ?? fontSize;
            const [first] = selectedTexts();
            if (first) restyleTexts({ fontSize: next(first) }, (stroke) => ({ ...stroke, fontSize: next(stroke) }));
        },
        toggleBold: () => restyleTexts({ bold: !selectedTexts().every(({ bold }) => bold) }),
        // The text box itself stays where it is.
        setAlign: (align) =>
            restyleTexts({ align }, (stroke) => {
                const { left, top } = layoutTextBox(stroke);
                const { points } = textBoxAt({ ...stroke, align }, left, top);
                return { ...stroke, align, points: points.map((point) => point.map(toCoordinate)) };
            }),
        deleteSelection: () => {
            settle();
            const ids = selected().map((stroke) => stroke.id);
            if (ids.length === 0 || !canChange()) return;
            removeIds(ids);
            sendChange("erase-strokes", { ids, changeId: crypto.randomUUID() }, applyNews);
        },
        // The server makes the copies, which are then selected.
        duplicateSelection: () => {
            settle();
            const items = selected();
            if (selectedMovable().length === 0 || !canChange()) return;
            const { right, bottom } = areaOf(items);
            const by = DUPLICATE_OFFSET_PX / zoom();
            const move = [right, bottom].map((edge) => toCoordinate(edge + by <= BOARD_LIMIT ? by : -by));
            const payload = { ids: items.map((stroke) => stroke.id), move, changeId: crypto.randomUUID() };
            sendChange("duplicate-strokes", payload, (res) => {
                applyNews(res);
                if (state.tool === "select") update({ selection: [...new Set(res.strokes.map((stroke) => stroke.lineId))] });
            });
        },
        // `time` is when the pointer was there, in milliseconds.
        moveTo: (x, y, withShift = false, time = performance.now()) => {
            if (eraser) eraseTo(x, y);
            else if (lasso) stretchLasso(x, y);
            else if (drag) dragTo(x, y, withShift);
            else if (connecting) connectTo(x, y);
            else if (isShape(current?.type)) stretchTo(x, y, withShift);
            else addPoint(x, y, time);
        },
        release: () => {
            eraser = null;
            endLasso();
            closeEditor();
            endDrag();
            endStroke();
            endConnecting();
            const at = placing;
            placing = null;
            if (at) (isText(state.tool) ? addText : addNote)(at);
        },
        cancel: () => {
            eraser = null;
            placing = null;
            clearTimeout(choosing?.timer);
            choosing = null;
            // Something can only still be open here when view-only was turned on. The server always lets us let go of it.
            const openId = state.editing?.id;
            if (openId) {
                const { changeId } = edits.get(openId);
                dropEdit(openId);
                if (ready && isConnected()) {
                    // An empty text box is taken away.
                    getSocket().emit("edit-text", { boardId: id, id: openId, changeId, done: true }, (res) => res?.ok && applyNews(res));
                } else {
                    waiting.delete(openId);
                }
            }
            if (drag || connecting || lasso) {
                drag = null;
                connecting = null;
                lasso = null;
                notify();
            }
            if (!current) return;
            current = null;
            clearTimeout(previewTimer);
            previewTimer = null;
            if (previewedPoints > 0 && isConnected()) getSocket().emit("preview-stroke", { cancelled: true });
            notify();
        },

        // Task 24.7 — The server reverses this person's last change of any kind.
        undo: () => {
            settle();
            update({ error: "" });
            if (!canChange()) return;
            // A line the server hasn't answered yet is named, so the change before it isn't reversed instead.
            const changeId = pending.size === 0 && cuts.length === 0 ? [...waiting.values()].pop()?.lineId : undefined;
            if (changeId) removeWhere((stroke) => stroke.lineId === changeId);
            sendChange("undo-stroke", { changeId }, applyNews);
        },
        // Does this person's last undone change again.
        redo: () => {
            settle();
            update({ error: "" });
            if (canChange()) sendChange("redo-stroke", {}, applyNews);
        },
        clear: () => {
            settle();
            update({ error: "" });
            if (canChange()) sendChange("clear-whiteboard", {}, showCleared);
        },

        // Someone else's finished stroke replaces its preview.
        receiveStroke: (news) => {
            if (!news) return;
            const { by, ...stroke } = news;
            for (const [socketId, preview] of previews) {
                if (preview.id === stroke.id) forgetPreview(socketId);
            }
            addToEnd(stroke);
            const added = findStroke(stroke.id);
            if (added) follow.noteDrawing(by, [added]);
            notify();
        },
        // The next points of a line someone else is drawing. If any went missing, the finished stroke still arrives.
        receivePreview: ({ socketId, from, cancelled, ...stroke } = {}) => {
            if (cancelled) {
                forgetPreview(socketId);
                follow.forget(socketId);
                notify();
                return;
            }
            const known = previews.get(socketId);
            const isNext = known?.id === stroke.id && known.points.length === from;
            if (!isNext && from !== 0) return;
            forgetPreview(socketId);
            previews.set(socketId, {
                ...stroke,
                points: isNext ? [...known.points, ...stroke.points] : stroke.points,
                ...(isNext && stroke.widths && { widths: [...known.widths, ...stroke.widths] }),
                timer: setTimeout(() => {
                    forgetPreview(socketId);
                    notify();
                }, PREVIEW_EXPIRES_MS),
            });
            follow.noteDrawing(socketId, [previews.get(socketId)]);
            notify();
        },
        receiveChange: (news) => {
            applyNews(news);
            // Writing, moving and resizing count as drawing; another colour doesn't.
            const { by, strokes: added = [], changes = [] } = news || {};
            const moved = changes.filter((change) => ["text", "points", "place", "boxWidth"].some((name) => change[name] !== undefined));
            const touched = [...added, ...moved].map(({ id: strokeId }) => findStroke(strokeId)).filter(Boolean);
            if (touched.length === 0) return;
            follow.noteDrawing(by, touched);
            notify();
        },
        receiveCleared: showCleared,
        peerLeft: (socketId) => {
            forgetPreview(socketId);
            follow.forget(socketId);
            editors.forEach((editor, strokeId) => editor.socketId === socketId && editors.delete(strokeId));
            notify();
        },
    };
}
