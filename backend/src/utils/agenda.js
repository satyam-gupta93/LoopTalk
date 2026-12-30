// Task 23.2 — Rules for the meeting's agenda: an ordered list of { id, text, minutes, done }.
// `minutes` is the optional time box, null when there is none.
// Each function takes the current list and returns { agenda } with the new one, {} when nothing has to
// change, or { error } to send back. Callers check who may do this first.
import { randomUUID } from "crypto";
import { cleanText, isBlank } from "./pollRules.js";

const MAX_AGENDA_ITEMS = 30;
const MAX_ITEM_LENGTH = 200;
const MAX_ITEM_MINUTES = 180;

const refuse = (code, message) => ({ error: { code, message } });
const ITEM_REMOVED = refuse("ITEM_NOT_FOUND", "This agenda item has been removed.");

// Returns { values } with the cleaned item, or { error }.
const validateItem = ({ text: rawText, minutes = null }) => {
  const text = cleanText(rawText);
  if (isBlank(text)) return refuse("INVALID_ITEM", "Enter an agenda item.");
  if (text.length > MAX_ITEM_LENGTH) {
    return refuse("INVALID_ITEM", `An agenda item can be at most ${MAX_ITEM_LENGTH} characters.`);
  }
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_ITEM_MINUTES)) {
    return refuse("INVALID_ITEM", `The time must be 1 to ${MAX_ITEM_MINUTES} minutes.`);
  }
  return { values: { text, minutes } };
};

const replaceItem = (agenda, itemId, values) => {
  if (!agenda.some((item) => item.id === itemId)) return ITEM_REMOVED;
  return { agenda: agenda.map((item) => (item.id === itemId ? { ...item, ...values } : item)) };
};

export const addAgendaItem = (agenda, payload) => {
  if (agenda.length >= MAX_AGENDA_ITEMS) {
    return refuse("AGENDA_FULL", `The agenda can have at most ${MAX_AGENDA_ITEMS} items.`);
  }
  const { values, error } = validateItem(payload);
  if (error) return { error };
  return { agenda: [...agenda, { id: randomUUID(), ...values, done: false }] };
};

export const editAgendaItem = (agenda, payload) => {
  const { values, error } = validateItem(payload);
  if (error) return { error };
  return replaceItem(agenda, payload.itemId, values);
};

// Moves one place up or down. Relative to the item, so it still makes sense after someone else's change.
export const moveAgendaItem = (agenda, { itemId, direction }) => {
  if (direction !== "up" && direction !== "down") return refuse("INVALID_MOVE", "Choose up or down.");
  const from = agenda.findIndex((item) => item.id === itemId);
  if (from === -1) return ITEM_REMOVED;
  const to = direction === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= agenda.length) return {};
  const moved = [...agenda];
  [moved[from], moved[to]] = [moved[to], moved[from]];
  return { agenda: moved };
};

export const removeAgendaItem = (agenda, { itemId }) => {
  const left = agenda.filter((item) => item.id !== itemId);
  return left.length === agenda.length ? {} : { agenda: left };
};

// `done` is the state they want, so two people ticking at once doesn't untick it.
export const tickAgendaItem = (agenda, { itemId, done }) => replaceItem(agenda, itemId, { done: done === true });
