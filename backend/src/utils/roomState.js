// Task P.2 — Per-room live state snapshot for late joiners and reconnects.
// Keyed by normalized meeting code so state never leaks across meetings (Task 6.3)
// and is cleared when the meeting ends (Task 9.9).

import { createNotes } from "./meetingNotes.js";
import { createWhiteboard, getStrokesForHistory, releaseTexts } from "./whiteboard.js";

const roomStates = new Map();

const createEmptyRoomState = () => ({
  activeSharer: null,
  spotlight: null,
  raisedHands: [],
  activePoll: null,
  timer: null, // Task 22.1 — See meetingTimer.js
  agenda: [], // Task 23.2 — See agenda.js
  whiteboardPresenter: null, // See setWhiteboardOpen
});

const normalizeRoomKey = (roomKey) => String(roomKey || "").trim().toLowerCase();

export const getRoomState = (roomKey) => {
  const key = normalizeRoomKey(roomKey);
  if (!key) return createEmptyRoomState();
  let state = roomStates.get(key);
  if (!state) {
    state = createEmptyRoomState();
    roomStates.set(key, state);
  }
  return state;
};

// Task 23.1 — The shared notes. Not part of the snapshot, which is sent far too often for a long text.
export const getRoomNotes = (roomKey) => {
  const state = getRoomState(roomKey);
  state.notes ??= createNotes();
  return state.notes;
};

// Task 24.1 — The shared whiteboard. Kept out of the snapshot for the same reason.
export const getRoomWhiteboard = (roomKey) => {
  const state = getRoomState(roomKey);
  state.whiteboard ??= createWhiteboard();
  return state.whiteboard;
};

// Task 23.3 — What to keep when the meeting ends, or null when nothing was written. Read this just before
// clearRoomState with nothing awaited in between, so the last edits are included.
export const getNotesToSave = (roomKey) => {
  const state = roomStates.get(normalizeRoomKey(roomKey));
  const text = state?.notes?.text || "";
  const agenda = (state?.agenda || []).map(({ text: itemText, minutes, done }) => ({ text: itemText, minutes, done }));
  return text.trim() || agenda.length > 0 ? { text, agenda } : null;
};

// Task 24.3 — The same for the whiteboard, or null when nobody ever drew. A board that was used and then cleared is
// kept as a blank one.
export const getWhiteboardToSave = (roomKey) => {
  const board = roomStates.get(normalizeRoomKey(roomKey))?.whiteboard;
  if (!board?.used) return null;
  return { strokes: getStrokesForHistory(board), background: board.background, pattern: board.pattern };
};

// The hosts and co-hosts who have the whiteboard open, the first one first: { socketId, participantKey, since, view }. The
// others are told about that one, and their boards follow it.
const REOPEN_MS = 30 * 1000;
const MAX_VIEW_POSITION = 25000; // as far as the board goes
const MAX_VIEW_SIZE = 10000;

const presenterOf = (state) => {
  const [first] = state?.whiteboardOpeners || [];
  return first ? { socketId: first.socketId, since: first.since, view: first.view } : null;
};

// What someone sees of the board: its middle and zoom, and how large it is on their screen. Null when it isn't valid.
const readView = (payload) => {
  const { x, y, zoom, width, height } = payload || {};
  const isValid =
    [x, y, zoom, width, height].every(Number.isFinite) &&
    Math.abs(x) <= MAX_VIEW_POSITION && Math.abs(y) <= MAX_VIEW_POSITION &&
    zoom > 0 && zoom <= 10 && [width, height].every((side) => side >= 1 && side <= MAX_VIEW_SIZE);
  return isValid ? { x, y, zoom, width, height } : null;
};

const closeWhiteboardFor = (state, socketId) => {
  const openers = state.whiteboardOpeners || [];
  const entry = openers.find((opener) => opener.socketId === socketId);
  if (!entry) return;
  state.whiteboardOpeners = openers.filter((opener) => opener !== entry);
  // The next one takes over without being announced as someone who just opened it.
  if (entry === openers[0] && openers[1]) openers[1].since = entry.since;
  state.whiteboardClosed ??= new Map();
  state.whiteboardClosed.set(entry.participantKey, { since: entry.since, closedAt: Date.now() });
};

// Call this only for a host or co-host, or to close it. `changed` says whether there is someone else to follow now.
export const setWhiteboardOpen = (roomKey, { socketId, participantKey = socketId, open, view }) => {
  const state = getRoomState(roomKey);
  const before = presenterOf(state);
  const openers = state.whiteboardOpeners || [];
  if (!open) {
    closeWhiteboardFor(state, socketId);
  } else if (!openers.some((opener) => opener.socketId === socketId)) {
    // Opening it again soon, or after a reconnect, isn't announced to everyone a second time.
    const closed = state.whiteboardClosed?.get(participantKey);
    const own = openers.findIndex((opener) => opener.participantKey === participantKey);
    const isAgain = closed && Date.now() - closed.closedAt < REOPEN_MS;
    const since = own !== -1 ? openers[own].since : isAgain ? closed.since : Date.now();
    // Before their own older connection, which may be dead without the server knowing yet.
    const place = own === -1 ? openers.length : own;
    state.whiteboardOpeners = openers.toSpliced(place, 0, { socketId, participantKey, since, view: readView(view) });
  }
  return { changed: presenterOf(state)?.socketId !== before?.socketId, snapshot: getRoomStateSnapshot(roomKey) };
};

// Remembers what they see. Returns it when the others follow this person, or null.
export const setWhiteboardView = (roomKey, socketId, payload) => {
  const openers = getRoomState(roomKey).whiteboardOpeners || [];
  const entry = openers.find((opener) => opener.socketId === socketId);
  const view = readView(payload);
  if (!entry || !view) return null;
  entry.view = view;
  return entry === openers[0] ? view : null;
};

export const getRoomStateSnapshot = (roomKey) => {
  const key = normalizeRoomKey(roomKey);
  const state = key ? roomStates.get(key) : null;
  if (!state) return createEmptyRoomState();
  return {
    activeSharer: state.activeSharer ? { ...state.activeSharer } : null,
    spotlight: state.spotlight ? { ...state.spotlight } : null,
    raisedHands: Array.isArray(state.raisedHands)
      ? state.raisedHands.map((entry) => ({ ...entry }))
      : [],
    activePoll: state.activePoll ? { ...state.activePoll } : null,
    timer: state.timer ? { ...state.timer } : null,
    agenda: state.agenda,
    whiteboardPresenter: presenterOf(state),
    // Lets each client count down correctly even when its own clock is wrong.
    serverNow: Date.now(),
  };
};

export const updateRoomState = (roomKey, patch = {}) => {
  const state = getRoomState(roomKey);
  if ("activeSharer" in patch) state.activeSharer = patch.activeSharer;
  if ("spotlight" in patch) state.spotlight = patch.spotlight;
  if ("raisedHands" in patch) {
    state.raisedHands = Array.isArray(patch.raisedHands) ? patch.raisedHands : [];
  }
  if ("activePoll" in patch) state.activePoll = patch.activePoll;
  if ("timer" in patch) state.timer = patch.timer;
  if ("agenda" in patch) state.agenda = patch.agenda;
  return getRoomStateSnapshot(roomKey);
};

export const isHandRaised = (roomKey, socketId) =>
  getRoomState(roomKey).raisedHands.some((entry) => entry.socketId === socketId);

// Task 18.1 — Raise or lower one hand. New hands go last, so the array stays in raise order.
export const setHandRaised = (roomKey, socketId, raised) => {
  const others = getRoomState(roomKey).raisedHands.filter((entry) => entry.socketId !== socketId);
  return updateRoomState(roomKey, {
    raisedHands: raised ? [...others, { socketId, raisedAt: Date.now() }] : others,
  });
};

// Task 18.3 — Hands of people whose connection dropped, keyed by their old socket id.
// They leave the live queue at once and return to the same place if the person reconnects in time.
const HAND_RECONNECT_MS = 30 * 1000;
const droppedHands = new Map(); // socketId -> { roomKey, participantKey, raisedAt, timer }

const forgetDroppedHand = (socketId) => {
  clearTimeout(droppedHands.get(socketId)?.timer);
  droppedHands.delete(socketId);
};

const forgetDroppedHandsInRoom = (roomKey) => {
  for (const [socketId, entry] of droppedHands) {
    if (entry.roomKey === roomKey) forgetDroppedHand(socketId);
  }
};

export const rememberDroppedHand = (roomKey, socketId, participantKey) => {
  const hand = getRoomState(roomKey).raisedHands.find((entry) => entry.socketId === socketId);
  if (!hand || !participantKey) return;
  forgetDroppedHand(socketId);
  const timer = setTimeout(() => droppedHands.delete(socketId), HAND_RECONNECT_MS);
  timer.unref?.();
  droppedHands.set(socketId, {
    roomKey: normalizeRoomKey(roomKey),
    participantKey,
    raisedAt: hand.raisedAt,
    timer,
  });
};

// Moves a reconnecting person's hand to their new socket. Returns the new snapshot, or null if there was none.
// `oldSocketIsTheirs` covers reconnecting before the server has noticed that the old socket died.
export const restoreHand = (roomKey, { fromSocketId, toSocketId, participantKey, oldSocketIsTheirs = false }) => {
  if (!fromSocketId || !participantKey || fromSocketId === toSocketId) return null;
  const { raisedHands } = getRoomState(roomKey);
  const dropped = droppedHands.get(fromSocketId);
  const isTheirDroppedHand =
    dropped?.participantKey === participantKey && dropped.roomKey === normalizeRoomKey(roomKey);
  const hand = isTheirDroppedHand
    ? dropped
    : oldSocketIsTheirs
      ? raisedHands.find((entry) => entry.socketId === fromSocketId)
      : null;
  if (!hand) return null;

  if (isTheirDroppedHand) forgetDroppedHand(fromSocketId);
  const others = raisedHands.filter(
    (entry) => entry.socketId !== fromSocketId && entry.socketId !== toSocketId
  );
  const laterIndex = others.findIndex((entry) => entry.raisedAt > hand.raisedAt);
  // `restored` tells hosts' clients not to announce this hand a second time.
  others.splice(laterIndex === -1 ? others.length : laterIndex, 0, {
    socketId: toSocketId,
    raisedAt: hand.raisedAt,
    restored: true,
  });
  return updateRoomState(roomKey, { raisedHands: others });
};

// Lowers every hand, including those of people who are mid-reconnect. Returns the lowered socket ids.
export const lowerAllHands = (roomKey) => {
  const loweredIds = getRoomState(roomKey).raisedHands.map((entry) => entry.socketId);
  forgetDroppedHandsInRoom(normalizeRoomKey(roomKey));
  return { loweredIds, snapshot: updateRoomState(roomKey, { raisedHands: [] }) };
};

// Remove a departing socket from live room state (sharer, spotlight, raised hands, whiteboard text being
// written). `emptyTextIds` are the text boxes that went with them.
export const clearSocketFromRoomState = (roomKey, socketId) => {
  const key = normalizeRoomKey(roomKey);
  if (!key || !socketId) return { changed: false, snapshot: createEmptyRoomState() };
  const state = roomStates.get(key);
  if (!state) return { changed: false, snapshot: createEmptyRoomState() };

  // Not part of the snapshot, so it doesn't count as a change to it.
  const emptyTextIds = state.whiteboard ? releaseTexts(state.whiteboard, socketId) : [];

  let changed = false;

  const presenter = presenterOf(state);
  closeWhiteboardFor(state, socketId);
  if (presenter?.socketId === socketId) changed = true;

  if (state.activeSharer && state.activeSharer.socketId === socketId) {
    state.activeSharer = null;
    changed = true;
  }

  if (state.spotlight && state.spotlight.socketId === socketId) {
    state.spotlight = null;
    changed = true;
  }

  if (Array.isArray(state.raisedHands) && state.raisedHands.length > 0) {
    const filtered = state.raisedHands.filter((entry) => entry.socketId !== socketId);
    if (filtered.length !== state.raisedHands.length) {
      state.raisedHands = filtered;
      changed = true;
    }
  }

  return { changed, snapshot: getRoomStateSnapshot(key), emptyTextIds };
};

export const clearRoomState = (roomKey) => {
  const key = normalizeRoomKey(roomKey);
  if (!key) return;
  forgetDroppedHandsInRoom(key);
  roomStates.delete(key);
};
