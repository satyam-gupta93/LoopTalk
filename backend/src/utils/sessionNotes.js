// Task 23.3 — Saving and reading the notes of finished meetings. Callers check who may read them first.
import { SessionNotes } from "../models/sessionNotesModel.js";

// `notes` comes from getNotesToSave, which is null when there is nothing worth keeping.
// Never throws: the meeting has already ended, and the rest of its cleanup must still run.
export const saveSessionNotes = async ({ meetingId, endedAt, notes }) => {
  if (!notes) return;
  try {
    await SessionNotes.create({ meeting: meetingId, endedAt, ...notes });
  } catch (err) {
    console.error("Failed to save the meeting's notes:", err);
  }
};

// One entry for each time the meeting ended with notes, newest first.
export const listSessionNotes = async (meetingId) => {
  const sessions = await SessionNotes.find({ meeting: meetingId }).sort({ endedAt: -1, _id: -1 }).lean();
  return sessions.map(({ _id, endedAt, text, agenda }) => ({ id: String(_id), endedAt, text, agenda }));
};
