// Task 24.3 — Saving and reading the whiteboards of finished meetings. Callers check who may read them first.
import { SessionWhiteboard } from "../models/sessionWhiteboardModel.js";

// `whiteboard` comes from getWhiteboardToSave, which is null when the whiteboard was never used.
// Never throws: the meeting has already ended, and the rest of its cleanup must still run.
export const saveSessionWhiteboard = async ({ meetingId, endedAt, whiteboard }) => {
  if (!whiteboard) return;
  try {
    await SessionWhiteboard.create({ meeting: meetingId, endedAt, ...whiteboard });
  } catch (err) {
    console.error("Failed to save the meeting's whiteboard:", err);
  }
};

// Every time the meeting ended with a whiteboard, newest first, and the drawing of one of them: `sessionId`, or the
// newest. Only one, because a full board is a few megabytes. `board` is null when there isn't one.
export const readSessionWhiteboards = async (meetingId, sessionId) => {
  const saved = await SessionWhiteboard.find({ meeting: meetingId })
    .select("endedAt")
    .sort({ endedAt: -1, _id: -1 })
    .lean();
  const sessions = saved.map(({ _id, endedAt }) => ({ id: String(_id), endedAt }));
  const wanted = sessionId ? sessions.find(({ id }) => id === sessionId) : sessions[0];
  if (!wanted) return { sessions, board: null };
  const { strokes, background, pattern } = await SessionWhiteboard.findById(wanted.id)
    .select("strokes background pattern")
    .lean();
  return { sessions, board: { ...wanted, strokes, background, pattern } };
};
