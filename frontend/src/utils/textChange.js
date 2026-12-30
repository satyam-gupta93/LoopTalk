// Task 23.1 — Changes to a shared text. A change walks through the text from the start as a list of parts:
//   5  keeps the next 5 characters,  -3  removes the next 3,  "hi"  inserts text.
// The kept and removed characters always add up to the length of the text it was made for.
// backend/src/utils/textChange.js has the same rules and must stay in step with this file.

const isInsert = (part) => typeof part === "string";

const addPart = (change, part) => {
    if (!part) return;
    const last = change.length - 1;
    const canMerge =
        last >= 0 && (isInsert(part) ? isInsert(change[last]) : !isInsert(change[last]) && part > 0 === change[last] > 0);
    if (canMerge) change[last] += part;
    else change.push(part);
};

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

// One change that does the same as `first` followed by `second`.
export const joinChanges = (first, second) => {
    const result = [];
    let i = 0;
    let j = 0;
    let a = first[0];
    let b = second[0];
    while (a !== undefined || b !== undefined) {
        if (!isInsert(a) && a < 0) {
            addPart(result, a);
            a = first[++i];
            continue;
        }
        if (isInsert(b)) {
            addPart(result, b);
            b = second[++j];
            continue;
        }
        if (a === undefined || b === undefined) throw new Error("The changes don't follow each other.");
        const aLength = isInsert(a) ? a.length : a;
        const length = Math.min(aLength, Math.abs(b));
        if (b > 0) addPart(result, isInsert(a) ? a.slice(0, length) : length);
        else if (!isInsert(a)) addPart(result, -length);
        if (aLength === length) a = first[++i];
        else a = isInsert(a) ? a.slice(length) : a - length;
        b = Math.abs(b) === length ? second[++j] : b - Math.sign(b) * length;
    }
    return result;
};

const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code) => code >= 0xdc00 && code <= 0xdfff;

// The change that turns `before` into `after`, or null when they are the same. `caret` is where the cursor
// ended up in `after`, which tells apart edits that look alike, such as which "l" was added to "hello". Leave it out when it isn't known.
export const findChange = (before, after, caret = 0) => {
    if (before === after) return null;
    const maxSuffix = Math.min(before.length, after.length - caret);
    let suffix = 0;
    while (suffix < maxSuffix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
    const maxPrefix = Math.min(before.length, after.length) - suffix;
    let prefix = 0;
    while (prefix < maxPrefix && before[prefix] === after[prefix]) prefix++;
    // Never cut an emoji in half; half of one can't be sent.
    if (prefix > 0 && isHighSurrogate(before.charCodeAt(prefix - 1))) prefix--;
    if (suffix > 0 && isLowSurrogate(before.charCodeAt(before.length - suffix))) suffix--;

    const change = [];
    addPart(change, prefix);
    addPart(change, -(before.length - prefix - suffix));
    addPart(change, after.slice(prefix, after.length - suffix));
    addPart(change, suffix);
    return change;
};

// Where a cursor ends up after a change. Text inserted right at the cursor goes after it.
export const movePosition = (position, change) => {
    let start = 0;
    let moved = position;
    for (const part of change) {
        if (start >= position) break;
        if (isInsert(part)) {
            moved += part.length;
            continue;
        }
        if (part < 0) moved -= Math.min(-part, position - start);
        start += Math.abs(part);
    }
    return moved;
};
