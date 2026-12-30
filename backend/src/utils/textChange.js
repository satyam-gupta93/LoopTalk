// Task 23.1 — Changes to a shared text. A change walks through the text from the start as a list of parts:
//   5  keeps the next 5 characters,  -3  removes the next 3,  "hi"  inserts text.
// The kept and removed characters always add up to the length of the text it was made for.
// frontend/src/utils/textChange.js has the same rules and must stay in step with this file.

const isInsert = (part) => typeof part === "string";

const addPart = (change, part) => {
  if (!part) return;
  const last = change.length - 1;
  const canMerge =
    last >= 0 && (isInsert(part) ? isInsert(change[last]) : !isInsert(change[last]) && part > 0 === change[last] > 0);
  if (canMerge) change[last] += part;
  else change.push(part);
};

// How long the text has to be for this change to fit.
export const textLengthFor = (change) =>
  change.reduce((total, part) => total + (isInsert(part) ? 0 : Math.abs(part)), 0);

export const applyChange = (text, change) => {
  let position = 0;
  let result = "";
  for (const part of change) {
    if (isInsert(part)) {
      result += part;
      continue;
    }
    if (part > 0) result += text.slice(position, position + part);
    position += Math.abs(part);
  }
  return result;
};

// Both changes were made to the same text. Returns `change` rewritten to run after `other`, keeping both.
// `goesFirst` decides whose text comes first when both insert at the same place.
export const rebaseChange = (change, other, goesFirst) => {
  const result = [];
  let i = 0;
  let j = 0;
  let mine = change[0];
  let theirs = other[0];
  while (mine !== undefined || theirs !== undefined) {
    if (isInsert(mine) && (goesFirst || !isInsert(theirs))) {
      addPart(result, mine);
      mine = change[++i];
      continue;
    }
    if (isInsert(theirs)) {
      addPart(result, theirs.length);
      theirs = other[++j];
      continue;
    }
    if (mine === undefined || theirs === undefined) throw new Error("The changes are for different texts.");
    const length = Math.min(Math.abs(mine), Math.abs(theirs));
    // Text the other change has already removed needs nothing more.
    if (theirs > 0) addPart(result, mine > 0 ? length : -length);
    mine = Math.abs(mine) === length ? change[++i] : mine - Math.sign(mine) * length;
    theirs = Math.abs(theirs) === length ? other[++j] : theirs - Math.sign(theirs) * length;
  }
  return result;
};
