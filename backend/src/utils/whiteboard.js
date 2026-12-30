// Task 24.1 — The meeting's one whiteboard. Points are in board units, the same for everyone whatever their screen
// size or zoom.
import { randomUUID } from "crypto";

// Task 24.4 — How far from the start a point may be, in every direction (also in frontend/src/utils/whiteboardDraw.js).
const BOARD_LIMIT = 25000;
const MAX_POINTS = 500;
const MAX_STROKE_WIDTH = 40;
// The background everyone sees (frontend/src/utils/whiteboardBackground.js).
const DEFAULT_BACKGROUND = "#ffffff";
const PATTERNS = new Set(["none", "grid", "dots", "lines"]);
const MAX_ID_LENGTH = 64;
// Task 24.6 — Shapes have two points: opposite corners, or a start and an end (frontend/src/utils/whiteboardShapes.js).
const SHAPE_TYPES = new Set(["rectangle", "circle", "triangle", "line", "arrow", "curved-arrow"]);
const MIN_SHAPE_SIZE = 1;
// The kinds of pen (frontend/src/utils/whiteboardPens.js). A fountain pen's line also has `widths`: how wide it is at each
// point, as a share of its `width`.
const PEN_TYPES = new Set(["pencil", "ballpoint", "marker", "highlighter", "fountain", "crayon", "fineliner"]);
const MIN_WIDTH_SHARE = 0.05;
// Tasks 24.8 & 24.9 — What people can write in, and how much. A sticky note has two opposite corners. A text box has one
// point: the top of its left edge, middle or right edge, depending on `align` (frontend/src/utils/whiteboardText.js).
const TEXT_LENGTHS = new Map([["note", 500], ["text", 2000]]);
const ALIGNMENTS = new Set(["left", "center", "right"]);
// Task 24.10 — A connector joins two of these: `from` and `to` are their ids. It has no points, because every screen works
// out where it runs from where those two are (frontend/src/utils/whiteboardConnectors.js).
const CONNECTABLE_TYPES = new Set(["rectangle", "circle", "triangle", "note", "text"]);
const CONNECTOR_POINTS = 2; // what it counts as
const MIN_FONT_SIZE = 4;
const MAX_FONT_SIZE = 400;
// Keeps the board small enough to hold in memory and send to late joiners.
const MAX_STROKES = 5000;
const MAX_BOARD_POINTS = 200000;
// This much text counts as one point, because it takes up about as much space when the board is saved.
const CHARACTERS_PER_POINT = 10;
// How many strokes one message may change. A few numbers each, so it stays under Socket.IO's 1 MB limit.
const MAX_CHANGED = MAX_STROKES;
// How many separate parts of one line can be erased.
const MAX_GAPS = 500;
// Task 24.7 — How many changes can be undone and redone, for everyone together.
const MAX_HISTORY = 1000;

const INVALID_STROKE = {
  error: { code: "INVALID_STROKE", message: "That couldn't be added to the whiteboard. Please try again." },
};

const INVALID_REQUEST = { error: { code: "INVALID_REQUEST", message: "Invalid request." } };
const OUTSIDE_BOARD = { error: { code: "OUTSIDE_BOARD", message: "That would go past the edge of the whiteboard." } };
const BOARD_FULL = { error: { code: "BOARD_FULL", message: "The whiteboard is full." } };

// Task 24.2 — The answer to a line that was erased, undone or cleared away before it was sent again.
const LINE_REMOVED = { error: { code: "LINE_REMOVED", message: "That line was already removed." } };
const TEXT_REMOVED = { error: { code: "TEXT_REMOVED", message: "That text was removed." } };
const textBusy = ({ name }, type) => ({ error: { code: "TEXT_BUSY", message: `${name} is editing this ${type}.` } });

// `id` changes when the board is cleared, the server restarts or a new session starts, so an old line never lands on
// a new board. `strokes` holds { stroke, ownerKey } by stroke id, oldest first; a stroke is anything on the board, a
// pen line, a shape, a note, a text box or a connector, told apart by its `type`. A connector never stays without the
// two things it joins. `used` is true once anyone has drawn, even if it was all removed again. `history` holds what each
// person did, oldest first, so they can undo it, and `undone` the opposite of what they undid, so they can redo it.
// `heldPoints` counts the points of removed strokes those two keep. `editors` holds who is writing in which note or text
// box, { ownerKey, socketId, name } by stroke id.
export const createWhiteboard = () => ({
  id: randomUUID(),
  background: DEFAULT_BACKGROUND,
  pattern: "none",
  strokes: new Map(),
  removedIds: new Set(),
  pointCount: 0,
  nextOrder: 1,
  history: [],
  undone: [],
  heldPoints: 0,
  editors: new Map(),
  used: false,
});

// Sorted, because undoing a delete puts strokes back at the end of the map.
const inOrder = (board) =>
  [...board.strokes.values()].map(({ stroke }) => stroke).sort((a, b) => a.order - b.order);

const editorForClient = (id, { socketId, name }) => ({ id, socketId, name });

export const getWhiteboardForClient = (board) => ({
  id: board.id,
  background: board.background,
  pattern: board.pattern,
  strokes: inOrder(board),
  editors: [...board.editors].map(([id, editor]) => editorForClient(id, editor)),
});

// Task 24.3 — Only what is needed to draw the board again. Only things with a connector keep their id.
export const getStrokesForHistory = (board) => {
  const isGone = (id) => isEmptyText(board.strokes.get(id).stroke);
  const strokes = inOrder(board).filter((stroke) =>
    isConnector(stroke) ? !isGone(stroke.from) && !isGone(stroke.to) : !isEmptyText(stroke)
  );
  const connected = new Set(strokes.filter(isConnector).flatMap(({ from, to }) => [from, to]));
  return strokes.map(
    ({ id, type, pen, color, width, points, widths, gaps, place, text, fontSize, bold, align, boxWidth, from, to, curved, arrow }) => ({
      ...(connected.has(id) && { id }),
      type,
      color,
      width,
      points: place ? points.map((point) => toPlace(place, point).map(round)) : points,
      ...(pen && { pen }),
      ...(widths && { widths }),
      ...(gaps?.length > 0 && { gaps }),
      ...(TEXT_LENGTHS.has(type) && { text }),
      ...(type === "text" && { fontSize, bold, align, boxWidth }),
      ...(type === "connector" && { from, to, curved, arrow }),
    })
  );
};

const isCoordinate = (value) => Number.isFinite(value) && Math.abs(value) <= BOARD_LIMIT;
const isValidPoint = (point) =>
  Array.isArray(point) && point.length === 2 && point.every(isCoordinate);
const round = (value) => Math.round(value * 10) / 10;

const isColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const isTextFor = (type, value) => typeof value === "string" && value.length <= TEXT_LENGTHS.get(type);
// Empty text boxes don't stay on the board, because nobody could see them. Empty notes do.
const isEmptyText = ({ type, text }) => type === "text" && text.trim() === "";
const isConnector = ({ type }) => type === "connector";
// What can be changed about something besides its place. Without a `boxWidth` a text box is as wide as its text.
const LOOKS = new Map([
  ["note", { color: isColor }],
  ["text", {
    color: isColor,
    fontSize: (value) => Number.isFinite(value) && value >= MIN_FONT_SIZE && value <= MAX_FONT_SIZE,
    bold: (value) => typeof value === "boolean",
    align: (value) => ALIGNMENTS.has(value),
    boxWidth: (value) => value === null || (Number.isFinite(value) && value >= 1 && value <= BOARD_LIMIT * 2),
  }],
]);
// Line breaks are the only control characters kept.
const cleanText = (text) => text.replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]/gu, " ");
const isId = (value) => typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH;

const isValidShape = (type, points) => {
  if (type === "text") return points.length === 1;
  if (points.length !== 2) return false;
  const [[ax, ay], [bx, by]] = points;
  const sides = [Math.abs(bx - ax), Math.abs(by - ay)];
  // A line may be flat, a note may not.
  return (type === "note" ? Math.min(...sides) : Math.max(...sides)) >= MIN_SHAPE_SIZE;
};

// Lines from before there were several pens have no `pen`.
const isValidPen = (type, pen, points, widths) => {
  if (pen !== undefined && (type !== "pen" || !PEN_TYPES.has(pen))) return false;
  if (pen !== "fountain") return widths === undefined;
  return (
    Array.isArray(widths) && widths.length === points.length &&
    widths.every((share) => Number.isFinite(share) && share >= MIN_WIDTH_SHARE && share <= 1)
  );
};
const isValidWidth = (value) => Number.isFinite(value) && value >= 1 && value <= MAX_STROKE_WIDTH;

const readConnector = ({ id, color, width, from, to, curved, arrow }) => {
  const isValid =
    [id, from, to].every(isId) && from !== to && isColor(color) && isValidWidth(width) &&
    typeof curved === "boolean" && typeof arrow === "boolean";
  if (!isValid) return INVALID_STROKE;
  return { stroke: { id, lineId: id, type: "connector", color, width, points: [], from, to, curved, arrow } };
};

// Returns { stroke } holding only the known fields, or { error }. A very long line arrives as several strokes with
// the same `lineId`.
const readStroke = (payload = {}) => (isConnector(payload) ? readConnector(payload) : readDrawing(payload));
const readDrawing = ({ id, lineId = id, type = "pen", pen, color, width, points, widths, text = "", fontSize, bold, align, boxWidth = null }) => {
  const hasText = TEXT_LENGTHS.has(type);
  const look = { color, fontSize, bold, align, boxWidth };
  if (
    !isId(id) || !isId(lineId) || (type !== "pen" && !hasText && !SHAPE_TYPES.has(type)) ||
    !isColor(color) || (hasText && !isTextFor(type, text)) ||
    (type === "text" && !Object.entries(LOOKS.get(type)).every(([name, isValid]) => isValid(look[name]))) ||
    !isValidWidth(width) ||
    !Array.isArray(points) || points.length === 0
  ) {
    return INVALID_STROKE;
  }
  if (points.length > MAX_POINTS) {
    return { error: { code: "STROKE_TOO_LONG", message: "That line is too long. Please draw a shorter one." } };
  }
  if (!points.every(isValidPoint) || (type !== "pen" && !isValidShape(type, points))) return INVALID_STROKE;
  if (!isValidPen(type, pen, points, widths)) return INVALID_STROKE;
  const stroke = { id, lineId, type, color, width, points: points.map(([x, y]) => [round(x), round(y)]) };
  if (pen) stroke.pen = pen;
  if (widths) stroke.widths = widths.map((share) => Math.round(share * 100) / 100);
  if (hasText) stroke.text = cleanText(text);
  return { stroke: type === "text" ? { ...stroke, fontSize, bold, align, boxWidth } : stroke };
};

// Task 24.7 — A pen line that was moved or resized keeps its points and gets a `place`: [scaleX, scaleY, moveX, moveY].
// That is far less to send than up to 500 points, and resizing again and again loses no detail.
const NOT_MOVED = [1, 1, 0, 0];
const toPlace = ([scaleX, scaleY, moveX, moveY], [x, y]) => [x * scaleX + moveX, y * scaleY + moveY];
const isValidPlace = (place, points) =>
  Array.isArray(place) && place.length === 4 && place.every(Number.isFinite) && place[0] > 0 && place[1] > 0 &&
  // One unit of room for rounding.
  points.every((point) => toPlace(place, point).every((value) => Math.abs(value) <= BOARD_LIMIT + 1));

// What was erased from a pen line, as [start, end] parts in order: 2.5 is halfway between its third and fourth point. The
// line itself stays whole, so it doesn't matter who erases from it, moves it or undoes something first
// (frontend/src/utils/whiteboardGaps.js).
const joinGaps = (gaps) => {
  const joined = [];
  [...gaps].sort((a, b) => a[0] - b[0]).forEach(([start, end]) => {
    const last = joined.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else joined.push([start, end]);
  });
  return joined;
};
const withoutGaps = (gaps, taken) =>
  taken.reduce(
    (left, [start, end]) =>
      left.flatMap(([from, to]) =>
        end <= from || start >= to
          ? [[from, to]]
          : [[from, Math.min(to, start)], [Math.max(from, end), to]].filter(([a, b]) => b > a)
      ),
    gaps
  );
const isAllErased = ({ points }, gaps) => gaps.length === 1 && gaps[0][0] <= 0 && gaps[0][1] >= points.length - 1;
// A dot is erased whole, as [0, 0].
const areGaps = (gaps, { points }) =>
  Array.isArray(gaps) && gaps.length > 0 && gaps.length <= MAX_GAPS &&
  gaps.every(
    (gap) =>
      Array.isArray(gap) && gap.length === 2 && gap.every(Number.isFinite) &&
      gap[0] >= 0 && gap[1] <= points.length - 1 && (gap[0] < gap[1] || points.length === 1)
  );

// What this person did, as one step to undo. Messages with the same `changeId` belong together, e.g. the parts of a
// long line or everything erased in one go. `changed` holds { before, after } by stroke id, each with only the
// properties that changed, so undoing a move leaves alone what someone else wrote in the note since. `cut` holds the parts
// of lines this step erased that weren't already, by stroke id, and `uncut` those it brought back.
const newStep = (ownerKey, changeId) => ({
  ownerKey, changeId, added: [], removed: [], changed: new Map(), cut: new Map(), uncut: new Map(),
});
const stepFor = (board, ownerKey, changeId) => {
  // After something new, what they undid before can't be redone.
  const isTheirs = (step) => step.ownerKey === ownerKey;
  if (board.undone.some(isTheirs)) {
    board.undone.filter(isTheirs).forEach((step) => (board.heldPoints -= pointsHeldBy(step)));
    board.undone = board.undone.filter((step) => !isTheirs(step));
  }
  const last = board.history.findLast(isTheirs);
  if (last?.changeId === changeId) return last;
  const step = newStep(ownerKey, changeId);
  board.history.push(step);
  return step;
};
// How much of the board's limit a stroke takes.
const sizeOf = ({ points, widths = [], gaps = [], text = "" }) =>
  (points.length || CONNECTOR_POINTS) + Math.ceil(widths.length / 2) + gaps.length + Math.ceil(text.length / CHARACTERS_PER_POINT);
const replaceStroke = (board, entry, stroke) => {
  board.pointCount += sizeOf(stroke) - sizeOf(entry.stroke);
  entry.stroke = stroke;
};
// Changes some properties of a stroke that is on the board, and remembers them in the step.
const setProperties = (board, step, entry, properties) => {
  const { stroke } = entry;
  const record = step.changed.get(stroke.id) || { before: {}, after: {} };
  Object.entries(properties).forEach(([name, value]) => {
    // If someone else changed it in the middle of this step, undo goes back to theirs.
    if (!(name in record.after) || stroke[name] !== record.after[name]) {
      record.before[name] = name === "place" ? stroke.place || NOT_MOVED : stroke[name];
    }
    record.after[name] = value;
  });
  step.changed.set(stroke.id, record);
  replaceStroke(board, entry, { ...stroke, ...properties });
};
const pointsHeldBy = ({ removed, cut = new Map(), uncut = new Map() }) =>
  removed.reduce((sum, { stroke }) => sum + sizeOf(stroke), 0) +
  [...cut.values(), ...uncut.values()].reduce((sum, gaps) => sum + gaps.length, 0);
// Forgets the oldest steps, so drawing and erasing over and over can't fill the server's memory. Being able to undo matters
// more than being able to redo.
const trimHistory = (board) => {
  while (board.history.length + board.undone.length > MAX_HISTORY || board.heldPoints > MAX_BOARD_POINTS) {
    board.heldPoints -= pointsHeldBy((board.undone.length > 0 ? board.undone : board.history).shift());
  }
};

const hasRoomFor = (board, strokes) =>
  board.strokes.size + strokes.length <= MAX_STROKES &&
  strokes.reduce((sum, stroke) => sum + sizeOf(stroke), board.pointCount) <= MAX_BOARD_POINTS;

const putOnBoard = (board, entry) => {
  board.strokes.set(entry.stroke.id, entry);
  board.pointCount += sizeOf(entry.stroke);
  board.used = true;
};
// Returns the entries that were still there, followed by the connectors that went with them.
const takeOffBoard = (board, ids) => {
  const wanted = new Set(ids);
  const connectors = [...board.strokes.values()].filter(
    ({ stroke }) => !wanted.has(stroke.id) && (wanted.has(stroke.from) || wanted.has(stroke.to))
  );
  const entries = [...ids.map((id) => board.strokes.get(id)).filter(Boolean), ...connectors];
  entries.forEach(({ stroke }) => {
    board.strokes.delete(stroke.id);
    board.editors.delete(stroke.id);
    board.removedIds.add(stroke.id);
    board.pointCount -= sizeOf(stroke);
  });
  return entries;
};

// Every change below returns { error }, or { news, answer }: what to send the others, if anything, and the sender.
// `news` holds the `ids` that were removed, `strokes` that were added or put back, `changes` as { id, ...properties },
// and `editors`: who started writing in a note or text box, or only its `id` when they stopped.

export const addStroke = (board, payload, ownerKey) => {
  const { stroke, error } = readStroke(payload);
  if (error) return { error };
  if (payload.boardId !== board.id || board.removedIds.has(stroke.id)) return LINE_REMOVED;
  const known = board.strokes.get(stroke.id);
  if (known) return { answer: { order: known.stroke.order } };
  if (isConnector(stroke)) {
    const ends = [stroke.from, stroke.to].map((id) => board.strokes.get(id)?.stroke);
    if (ends.some((end) => !end || isEmptyText(end))) return LINE_REMOVED;
    if (!ends.every(({ type }) => CONNECTABLE_TYPES.has(type))) return INVALID_STROKE;
  }
  if (!hasRoomFor(board, [stroke])) return BOARD_FULL;
  stroke.order = board.nextOrder++;
  putOnBoard(board, { stroke, ownerKey });
  stepFor(board, ownerKey, stroke.lineId).added.push(stroke.id);
  trimHistory(board);
  return { news: stroke, answer: { order: stroke.order } };
};

// The next few points of a line still being drawn; `from` is how many came before. Null when it isn't valid.
// `cancelled` takes back a line that was dropped, e.g. when it turned out to be the start of a pinch. Shapes have no
// preview: the others see them once they are finished.
export const readStrokePreview = (board, payload) => {
  if (payload?.cancelled === true) return { cancelled: true };
  const { stroke } = readStroke(payload);
  const from = payload?.from;
  if (!stroke || stroke.type !== "pen" || payload.boardId !== board.id || !Number.isInteger(from) || from < 0 || from + stroke.points.length > MAX_POINTS) return null;
  return { ...stroke, from };
};

const lineKey = ({ stroke, ownerKey }) => `${ownerKey} ${stroke.lineId}`;
const areIds = (ids) => Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_CHANGED && ids.every(isId);

// Task 24.2 — The eraser, and deleting a selection, take away every line they touched, whoever drew it.
export const eraseStrokes = (board, { boardId, ids, changeId = randomUUID() } = {}, ownerKey) => {
  if (!areIds(ids) || !isId(changeId)) return INVALID_REQUEST;
  if (boardId !== board.id) return { answer: { ids: [] } };
  const lineKeys = new Set(ids.map((id) => board.strokes.get(id)).filter(Boolean).map(lineKey));
  if (lineKeys.size === 0) return { answer: { ids: [] } };
  const whole = [...board.strokes.values()].filter((entry) => lineKeys.has(lineKey(entry)));
  const removed = takeOffBoard(board, whole.map(({ stroke }) => stroke.id));
  stepFor(board, ownerKey, changeId).removed.push(...removed);
  board.heldPoints += pointsHeldBy({ removed });
  trimHistory(board);
  const news = { ids: removed.map(({ stroke }) => stroke.id) };
  return { news, answer: news };
};

// Erases parts of pen lines, whoever drew them. Lines that nothing is left of are removed. Lines removed meanwhile are
// skipped. The answer also has the lines that had nothing new to erase, as they are now.
export const cutStrokes = (board, { boardId, strokes, changeId } = {}, ownerKey) => {
  if (!Array.isArray(strokes) || !areIds(strokes.map((stroke) => stroke?.id)) || !isId(changeId)) return INVALID_REQUEST;
  if (new Set(strokes.map(({ id }) => id)).size < strokes.length) return INVALID_REQUEST;
  if (boardId !== board.id) return {};
  const cuts = [];
  let growth = 0;
  for (const { id, gaps: wanted } of strokes) {
    const entry = board.strokes.get(id);
    if (!entry) continue;
    const { stroke } = entry;
    if (stroke.type !== "pen" || !areGaps(wanted, stroke)) return INVALID_REQUEST;
    const before = stroke.gaps || [];
    const gaps = joinGaps([...before, ...wanted]);
    if (gaps.length > MAX_GAPS) return INVALID_REQUEST;
    const isGone = isAllErased(stroke, gaps);
    if (!isGone) growth += gaps.length - before.length;
    cuts.push({ entry, gaps, isGone, added: withoutGaps(gaps, before) });
  }
  if (growth > 0 && board.pointCount + growth > MAX_BOARD_POINTS) return BOARD_FULL;

  const changes = cuts.filter(({ isGone }) => !isGone).map(({ entry, gaps }) => ({ id: entry.stroke.id, gaps }));
  const news = cuts.filter(({ isGone, added }) => isGone || added.length > 0);
  if (news.length === 0) return { answer: { ids: [], changes } };
  const step = stepFor(board, ownerKey, changeId);
  board.heldPoints -= pointsHeldBy(step);
  const ids = [];
  news.forEach(({ entry, gaps, isGone, added }) => {
    const { id } = entry.stroke;
    if (isGone) {
      step.removed.push(...takeOffBoard(board, [id]));
      ids.push(id);
      return;
    }
    replaceStroke(board, entry, { ...entry.stroke, gaps });
    step.cut.set(id, joinGaps([...(step.cut.get(id) || []), ...added]));
  });
  board.heldPoints += pointsHeldBy(step);
  trimHistory(board);
  const changed = new Set(news.map(({ entry }) => entry.stroke.id));
  return { news: { ids, changes: changes.filter(({ id }) => changed.has(id)) }, answer: { ids, changes } };
};

// What a request wants to change about a stroke, as { properties } or { error }.
const readChange = ({ type, points: ownPoints }, { id: _id, points, place, ...look }) => {
  if (type === "connector") return INVALID_REQUEST; // it follows what it joins
  if (type === "pen") return isValidPlace(place, ownPoints) ? { properties: { place: [...place] } } : OUTSIDE_BOARD;
  const isValid = LOOKS.get(type) || {};
  const names = Object.keys(look);
  if (!names.every((name) => Object.hasOwn(isValid, name) && isValid[name](look[name]))) return INVALID_REQUEST;
  if (points === undefined) return names.length > 0 ? { properties: look } : INVALID_REQUEST;
  if (!Array.isArray(points) || points.length !== ownPoints.length || !points.every(isValidPoint)) return OUTSIDE_BOARD;
  return { properties: { ...look, points: points.map((point) => point.map(round)) } };
};

// Task 24.7 — Moves or resizes strokes, or changes how notes and text look, whoever drew them. Each arrives with where
// it ends up rather than how far it moved, so when two people move the same one the last change simply wins. Strokes
// removed meanwhile are skipped.
export const changeStrokes = (board, { boardId, strokes, changeId } = {}, ownerKey) => {
  if (!Array.isArray(strokes) || !areIds(strokes.map((stroke) => stroke?.id)) || !isId(changeId)) return INVALID_REQUEST;
  if (boardId !== board.id) return {};
  const changed = [];
  for (const change of strokes) {
    const entry = board.strokes.get(change.id);
    if (!entry) continue;
    const { properties, error } = readChange(entry.stroke, change);
    if (error) return { error };
    changed.push([entry, properties]);
  }
  if (changed.length === 0) return {};
  const step = stepFor(board, ownerKey, changeId);
  changed.forEach(([entry, properties]) => setProperties(board, step, entry, properties));
  trimHistory(board);
  return { news: { changes: changed.map(([{ stroke }, properties]) => ({ id: stroke.id, ...properties })) } };
};

// Task 24.9 — Takes away a text box that was left empty. If it said something before, undo brings that back. Returns the
// ids of everything that went.
const removeEmptyText = (board, id, ownerKey) => {
  const [entry, ...connectors] = takeOffBoard(board, [id]);
  const ids = [id, ...connectors.map(({ stroke }) => stroke.id)];
  const emptied = board.history.findLast(
    (step) => step.ownerKey === ownerKey && step.changed.get(id)?.after.text !== undefined
  );
  const before = emptied && { ...entry.stroke, ...emptied.changed.get(id).before };
  if (!before || isEmptyText(before)) return ids;
  const removed = [{ ...entry, stroke: before }, ...connectors];
  emptied.changed.delete(id);
  emptied.removed.push(...removed);
  board.heldPoints += pointsHeldBy({ removed });
  return ids;
};

// Task 24.8 — Starts writing in a note or text box, saves its `text` if there is any, and with `done` lets go of it. Only
// one person writes at a time. The same person may take over from their own old connection, which can still look alive.
export const editText = (board, { boardId, id, text, changeId, done } = {}, ownerKey, { socketId, name } = {}) => {
  if (!isId(id) || !isId(changeId)) return INVALID_REQUEST;
  const entry = boardId === board.id ? board.strokes.get(id) : null;
  if (!entry || !TEXT_LENGTHS.has(entry.stroke.type)) return TEXT_REMOVED;
  const { type } = entry.stroke;
  if (text !== undefined && !isTextFor(type, text)) return INVALID_REQUEST;
  const editor = board.editors.get(id);
  if (editor && editor.ownerKey !== ownerKey) return textBusy(editor, type);
  const newText = text === undefined ? entry.stroke.text : cleanText(text);
  const growth = sizeOf({ ...entry.stroke, text: newText }) - sizeOf(entry.stroke);
  if (growth > 0 && board.pointCount + growth > MAX_BOARD_POINTS) return BOARD_FULL;

  const news = {};
  if (done === true) {
    if (board.editors.delete(id)) news.editors = [{ id }];
  } else if (editor?.socketId !== socketId) {
    board.editors.set(id, { ownerKey, socketId, name });
    news.editors = [editorForClient(id, { socketId, name })];
  }
  if (newText !== entry.stroke.text) {
    setProperties(board, stepFor(board, ownerKey, changeId), entry, { text: newText });
    trimHistory(board);
    news.changes = [{ id, text: newText }];
  }
  if (done === true && isEmptyText(entry.stroke)) {
    const ids = removeEmptyText(board, id, ownerKey);
    trimHistory(board);
    return { news: { ids }, answer: { ids } };
  }
  return news.editors || news.changes ? { news } : {};
};

// For someone who left. The others are told that they left, so the only other news is the `ids` of text boxes that were
// still empty, and of their connectors. If the person comes back, they may put theirs on the board after all.
export const releaseTexts = (board, socketId) => {
  const ids = [];
  board.editors.forEach((editor, id) => {
    if (editor.socketId !== socketId) return;
    board.editors.delete(id);
    if (!isEmptyText(board.strokes.get(id).stroke)) return;
    ids.push(...removeEmptyText(board, id, editor.ownerKey));
    board.removedIds.delete(id);
  });
  return ids;
};

// Task 24.7 — Copies strokes and moves the copies by `move`. They belong to the person who copied them. A connector is
// copied when both things it joins are, whether or not it was asked for.
export const duplicateStrokes = (board, { boardId, ids, move, changeId } = {}, ownerKey) => {
  if (!areIds(ids) || !isId(changeId) || !isValidPoint(move)) return INVALID_REQUEST;
  if (boardId !== board.id) return { answer: { strokes: [] } };
  const lineIds = new Map();
  const [moveX, moveY] = move;
  // Nobody would be writing in the copy of a text box that is still empty.
  const copyIds = new Map(
    ids.filter((id) => board.strokes.has(id) && !isEmptyText(board.strokes.get(id).stroke)).map((id) => [id, randomUUID()])
  );
  const isCopied = ({ stroke: { id, type, from, to } }) =>
    type === "connector" ? copyIds.has(from) && copyIds.has(to) : copyIds.has(id);
  const strokes = [...board.strokes.values()]
    .filter(isCopied)
    .sort((a, b) => a.stroke.order - b.stroke.order)
    .map((entry) => {
      const { stroke } = entry;
      if (isConnector(stroke)) {
        const id = randomUUID();
        return { ...stroke, id, lineId: id, from: copyIds.get(stroke.from), to: copyIds.get(stroke.to) };
      }
      const key = lineKey(entry);
      if (!lineIds.has(key)) lineIds.set(key, randomUUID());
      const [scaleX, scaleY, x, y] = stroke.place || NOT_MOVED;
      const position =
        stroke.type === "pen"
          ? { place: [scaleX, scaleY, x + moveX, y + moveY] }
          : { points: stroke.points.map(([px, py]) => [round(px + moveX), round(py + moveY)]) };
      return { ...stroke, ...position, id: copyIds.get(stroke.id), lineId: lineIds.get(key) };
    });
  if (!strokes.every(({ type, points, place }) => (type === "pen" ? isValidPlace(place, points) : points.every(isValidPoint)))) {
    return OUTSIDE_BOARD;
  }
  if (!hasRoomFor(board, strokes)) return BOARD_FULL;
  if (strokes.length === 0) return { answer: { strokes } };
  const step = stepFor(board, ownerKey, changeId);
  strokes.forEach((stroke) => {
    stroke.order = board.nextOrder++;
    putOnBoard(board, { stroke, ownerKey });
    step.added.push(stroke.id);
  });
  trimHistory(board);
  return { news: { strokes }, answer: { strokes } };
};

// Reverses the last step of this person in `from`, or the one with this `changeId`, and keeps the opposite step in `to`.
// Whatever someone else changed or removed since is left alone; if that is all of it, the step before is reversed.
const reverseLast = (board, from, to, ownerKey, changeId) => {
  for (;;) {
    const index = from.findLastIndex(
      (step) => step.ownerKey === ownerKey && (changeId === undefined || step.changeId === changeId)
    );
    if (index === -1) return {};
    const step = from[index];
    // Without a text box its writer put back themselves after a reconnect, or one that was still empty.
    const missing = step.removed.filter(({ stroke }) => !board.strokes.has(stroke.id) && !isEmptyText(stroke));
    const missingIds = new Set(missing.map(({ stroke }) => stroke.id));
    // Task 24.10 — A connector can't come back while something else removed one of the things it joins.
    const isThere = (id) => board.strokes.has(id) || missingIds.has(id);
    const canReturn = ({ stroke }) => !isConnector(stroke) || (isThere(stroke.from) && isThere(stroke.to));
    const putBack = missing.filter(canReturn);
    if (!hasRoomFor(board, putBack.map(({ stroke }) => stroke))) return BOARD_FULL;
    // Not while someone else is writing in it; the step is kept for later.
    for (const [id, { after }] of step.changed) {
      const editor = board.editors.get(id);
      if (editor && editor.ownerKey !== ownerKey && after.text !== undefined && after.text === board.strokes.get(id).stroke.text) {
        return textBusy(editor, board.strokes.get(id).stroke.type);
      }
    }
    from.splice(index, 1);
    board.heldPoints -= pointsHeldBy(step);
    // It comes back when that is reversed instead.
    missing.filter((entry) => !canReturn(entry)).forEach((entry) => {
      const { from: start, to: end } = entry.stroke;
      const holder = [...board.history, ...board.undone].find(({ removed }) =>
        removed.some(({ stroke: { id } }) => (id === start || id === end) && !isThere(id))
      );
      if (!holder) return;
      holder.removed.push(entry);
      board.heldPoints += sizeOf(entry.stroke);
    });

    const opposite = newStep(ownerKey, step.changeId);
    opposite.removed.push(...takeOffBoard(board, step.added));
    putBack.forEach((entry) => {
      putOnBoard(board, entry);
      board.removedIds.delete(entry.stroke.id);
      opposite.added.push(entry.stroke.id);
    });
    const changes = [];
    step.changed.forEach(({ before, after }, id) => {
      const entry = board.strokes.get(id);
      const names = Object.keys(after).filter((name) => entry?.stroke[name] === after[name]);
      if (names.length === 0) return;
      const pick = (values) => Object.fromEntries(names.map((name) => [name, values[name]]));
      const { stroke } = entry;
      replaceStroke(board, entry, { ...stroke, ...pick(before) });
      changes.push({ id, ...pick(before) });
      if (!isEmptyText(entry.stroke) || board.editors.has(id)) {
        opposite.changed.set(id, { before: pick(after), after: pick(before) });
        return;
      }
      // Back to before its first text, so it goes. It is kept with what it said.
      const [, ...connectors] = takeOffBoard(board, [id]);
      opposite.removed.push({ ...entry, stroke }, ...connectors);
    });
    // Only the parts of a line this person erased come back, not what others erased from it.
    new Set([...step.cut.keys(), ...step.uncut.keys()]).forEach((id) => {
      const entry = board.strokes.get(id);
      if (!entry) return;
      const { stroke } = entry;
      const before = stroke.gaps || [];
      const gaps = joinGaps([...withoutGaps(before, step.cut.get(id) || []), ...(step.uncut.get(id) || [])]);
      const [cut, uncut] = [withoutGaps(gaps, before), withoutGaps(before, gaps)];
      if (cut.length === 0 && uncut.length === 0) return;
      // Together with what others erased since, nothing is left of it.
      if (isAllErased(stroke, gaps)) {
        opposite.removed.push(...takeOffBoard(board, [id]));
        return;
      }
      replaceStroke(board, entry, { ...stroke, gaps });
      changes.push({ id, gaps });
      if (cut.length > 0) opposite.cut.set(id, cut);
      if (uncut.length > 0) opposite.uncut.set(id, uncut);
    });
    const ids = opposite.removed.map(({ stroke }) => stroke.id);
    if (ids.length > 0 || putBack.length > 0 || changes.length > 0) {
      to.push(opposite);
      board.heldPoints += pointsHeldBy(opposite);
      trimHistory(board);
      const news = { ids, strokes: putBack.map(({ stroke }) => stroke), changes };
      return { news, answer: news };
    }
  }
};

// Task 24.7 — Reverses this person's last change, or `changeId` when they undo a line that is still on its way here.
export const undoChange = (board, { boardId, changeId } = {}, ownerKey) =>
  boardId === board.id ? reverseLast(board, board.history, board.undone, ownerKey, changeId) : {};
// Does this person's last undone change again. Doing anything new forgets what was undone (see `stepFor`).
export const redoChange = (board, { boardId } = {}, ownerKey) =>
  boardId === board.id ? reverseLast(board, board.undone, board.history, ownerKey) : {};

// The colour and pattern behind the drawing, for everyone; either or both. They aren't part of undo, and stay when the
// board is cleared.
export const setBackground = (board, { background, pattern } = {}) => {
  const isValid =
    (background !== undefined || pattern !== undefined) &&
    (background === undefined || isColor(background)) && (pattern === undefined || PATTERNS.has(pattern));
  if (!isValid) return INVALID_REQUEST;
  const news = { ...(background && { background: background.toLowerCase() }), ...(pattern && { pattern }) };
  Object.assign(board, news);
  return { news };
};

export const clearWhiteboard = (board) =>
  Object.assign(board, createWhiteboard(), { used: board.used, background: board.background, pattern: board.pattern });
