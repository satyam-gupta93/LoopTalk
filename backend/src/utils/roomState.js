// Task P.2 — Per-room live state snapshot for late joiners and reconnects.
// Keyed by normalized meeting code so state never leaks across meetings (Task 6.3)
// and is cleared when the meeting ends (Task 9.9).

const roomStates = new Map();

const createEmptyRoomState = () => ({
  activeSharer: null,
  spotlight: null,
  raisedHands: [],
  activePoll: null,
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
  return getRoomStateSnapshot(roomKey);
};

// Remove a departing socket from live room state (sharer, spotlight, raised hands).
export const clearSocketFromRoomState = (roomKey, socketId) => {
  const key = normalizeRoomKey(roomKey);
  if (!key || !socketId) return { changed: false, snapshot: createEmptyRoomState() };
  const state = roomStates.get(key);
  if (!state) return { changed: false, snapshot: createEmptyRoomState() };

  let changed = false;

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

  return { changed, snapshot: getRoomStateSnapshot(key) };
};

export const clearRoomState = (roomKey) => {
  const key = normalizeRoomKey(roomKey);
  if (!key) return;
  roomStates.delete(key);
};
