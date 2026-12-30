// Task 23.1 — The meeting's one set of shared notes. Edits are applied in the order they arrive. Each one names
// the revision it was made on, so it can be adjusted for edits that arrived before it and nobody's text is lost.
import { randomUUID } from "crypto";
import { applyChange, rebaseChange, textLengthFor } from "./textChange.js";

const MAX_NOTES_LENGTH = 20000;
const MAX_CHANGE_PARTS = 2000;
const MAX_ID_LENGTH = 64;
// Recent changes are kept so slow or reconnecting people can catch up.
const MAX_KEPT_CHANGES = 2000;
const MAX_KEPT_SIZE = 500000;

const INVALID_EDIT = {
  error: { code: "INVALID_EDIT", message: "That edit couldn't be applied. Please try again." },
};
// The client answers this one by catching up and sending its edit again.
const OUT_OF_DATE = {
  error: { code: "OUT_OF_DATE", message: "The notes have changed. Please try again." },
};

// `id` changes when the server restarts or a new session starts, so old edits never reach new notes.
export const createNotes = () => ({ id: randomUUID(), text: "", revision: 0, changes: [], changesSize: 0 });

const isValidChange = (change) =>
  Array.isArray(change) &&
  change.length > 0 &&
  change.length <= MAX_CHANGE_PARTS &&
  change.every((part) =>
    typeof part === "string"
      ? part.length > 0 && part.length <= MAX_NOTES_LENGTH && !part.includes("\r")
      : Number.isSafeInteger(part) && part !== 0
  );

// The changes made after `revision`, or null when they are no longer all kept.
const changesSince = (notes, revision) => {
  if (!Number.isInteger(revision) || revision < 0 || revision > notes.revision) return null;
  const missed = notes.revision - revision;
  if (missed > notes.changes.length) return null;
  return missed === 0 ? [] : notes.changes.slice(-missed);
};

// What someone needs to be up to date: only the changes they missed when possible, otherwise the whole text.
export const catchUpNotes = (notes, { id, revision } = {}) => {
  const changes = id === notes.id ? changesSince(notes, revision) : null;
  return changes
    ? { id: notes.id, changes }
    : { id: notes.id, revision: notes.revision, text: notes.text };
};

// Returns { applied } to send to everyone, {} when this edit was already applied, or { error }.
export const editNotes = (notes, { id, revision, changeId, change } = {}) => {
  if (typeof changeId !== "string" || !changeId || changeId.length > MAX_ID_LENGTH || !isValidChange(change)) {
    return INVALID_EDIT;
  }
  if (id !== notes.id) return OUT_OF_DATE;
  if (notes.changes.some((entry) => entry.changeId === changeId)) return {};
  const earlier = changesSince(notes, revision);
  if (!earlier) return OUT_OF_DATE;

  let adjusted = change;
  try {
    // When two people insert at the same place, the later text goes in front. Each person's cursor then stays
    // next to their own text, so their next words don't get mixed together.
    for (const entry of earlier) adjusted = rebaseChange(adjusted, entry.change, true);
  } catch {
    return INVALID_EDIT;
  }
  if (textLengthFor(adjusted) !== notes.text.length) return INVALID_EDIT;

  const text = applyChange(notes.text, adjusted);
  if (text.length > MAX_NOTES_LENGTH) {
    return {
      error: {
        code: "NOTES_TOO_LONG",
        message: `Notes can be at most ${MAX_NOTES_LENGTH.toLocaleString("en-US")} characters.`,
      },
    };
  }
  // Half an emoji can't be sent to anyone.
  if (/\p{Surrogate}/u.test(text)) return INVALID_EDIT;

  notes.text = text;
  notes.revision += 1;
  const applied = { revision: notes.revision, changeId, change: adjusted };
  notes.changes.push(applied);
  notes.changesSize += JSON.stringify(adjusted).length;
  while (notes.changes.length > MAX_KEPT_CHANGES || notes.changesSize > MAX_KEPT_SIZE) {
    notes.changesSize -= JSON.stringify(notes.changes.shift().change).length;
  }
  return { applied: { id: notes.id, ...applied } };
};
