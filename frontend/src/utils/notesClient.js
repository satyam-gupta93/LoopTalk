import { applyChange, findChange, joinChanges, rebaseChange } from "./textChange.js";

// The server enforces the same limit (backend/src/utils/meetingNotes.js).
export const MAX_NOTES_LENGTH = 20000;
const SEND_DELAY_MS = 150;
const RETRY_DELAY_MS = 1000;
const ACK_TIMEOUT_MS = 8000;
const TOO_LONG_MESSAGE = `Notes can be at most ${MAX_NOTES_LENGTH.toLocaleString("en-US")} characters.`;
// The edit may still be fine after these; it is sent again instead of being undone.
const CATCH_UP_CODES = ["OUT_OF_DATE", "NOT_IN_MEETING"];

// Task 23.1 — This device's copy of the shared notes. Typing shows at once and is sent as small changes, one
// message at a time. Everything others type is merged into it, and it always ends up equal to the server's text.
// Kept outside React so typing doesn't re-render the whole call.
export default function createNotesClient(getSocket) {
    let id = null;
    let revision = 0;
    let serverText = "";
    let sent = null; // { changeId, change } waiting for the server
    let unsent = null; // typed since then
    let ready = false; // false until we have caught up with the server
    let held = null; // changes that arrived while an input method is composing a word
    let syncNumber = 0;
    let sendTimer = null;
    let state = { text: "", error: "", loaded: false };
    const listeners = new Set();

    const update = (patch) => {
        state = { ...state, ...patch };
        listeners.forEach((listener) => listener());
    };
    const isConnected = () => Boolean(getSocket()?.connected);

    const scheduleSend = (delay = SEND_DELAY_MS) => {
        if (!sendTimer) sendTimer = setTimeout(send, delay);
    };

    const discardEdits = (error) => {
        sent = null;
        unsent = null;
        update({ text: serverText, error });
    };

    function send() {
        sendTimer = null;
        if (!ready || !isConnected()) return;
        if (!sent) {
            if (!unsent) return;
            sent = { changeId: crypto.randomUUID(), change: unsent };
            unsent = null;
        }
        const { changeId, change } = sent;
        getSocket().timeout(ACK_TIMEOUT_MS).emit("edit-notes", { id, revision, changeId, change }, (timedOut, res) => {
            // Once accepted it comes back through receive(), like everyone else's changes.
            if (sent?.changeId !== changeId || res?.ok) return;
            if (timedOut || CATCH_UP_CODES.includes(res?.code)) {
                if (ready) catchUp();
            } else if (res?.code === "RATE_LIMITED") {
                scheduleSend(RETRY_DELAY_MS);
            } else {
                discardEdits(res?.message || "Something went wrong. Please try again.");
            }
        });
    }

    const receive = (incoming) => {
        if (!ready || incoming?.id !== id) return;
        if (held) {
            held.push(incoming);
            return;
        }
        if (incoming.revision <= revision) return;
        if (incoming.revision !== revision + 1) {
            catchUp();
            return;
        }
        revision = incoming.revision;
        serverText = applyChange(serverText, incoming.change);
        if (sent?.changeId === incoming.changeId) {
            sent = null;
            if (unsent) scheduleSend();
            return;
        }
        // Our own waiting edits move to sit on top of this one.
        let change = incoming.change;
        if (sent) {
            const moved = rebaseChange(sent.change, change, true);
            change = rebaseChange(change, sent.change, false);
            sent = { ...sent, change: moved };
        }
        if (unsent) {
            const moved = rebaseChange(unsent, change, true);
            change = rebaseChange(change, unsent, false);
            unsent = moved;
        }
        update({ text: applyChange(state.text, change) });
    };

    // Called after every join and reconnect. Edits made while the connection was down are kept and sent.
    function catchUp() {
        if (!isConnected()) return;
        ready = false;
        const number = ++syncNumber;
        getSocket().timeout(ACK_TIMEOUT_MS).emit("get-notes", { id, revision }, (timedOut, res) => {
            if (number !== syncNumber) return;
            if (timedOut || !res?.ok) {
                // Not being in the meeting is followed by another join, which calls this again.
                if (res?.code !== "NOT_IN_MEETING") {
                    setTimeout(() => number === syncNumber && catchUp(), RETRY_DELAY_MS);
                }
                return;
            }
            ready = true;
            if (res.changes) {
                res.changes.forEach((change) => receive({ id, ...change }));
            } else {
                const hadEdits = Boolean(sent || unsent);
                ({ id, revision, text: serverText } = res);
                if (held) held = [];
                discardEdits(hadEdits ? "Your last edits couldn't be saved because the connection was lost." : "");
            }
            update({ loaded: true });
            if (sent || unsent) scheduleSend();
        });
    }

    return {
        catchUp,
        receive,
        getState: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        // The editor's new text, and where its cursor is.
        edit: (text, caret) => {
            if (text.length > MAX_NOTES_LENGTH && text.length > state.text.length) {
                update({ error: TOO_LONG_MESSAGE });
                return;
            }
            const change = findChange(state.text, text, caret);
            if (!change) return;
            unsent = unsent ? joinChanges(unsent, change) : change;
            update({ text, error: "" });
            scheduleSend();
        },
        clearError: () => {
            if (state.error) update({ error: "" });
        },
        // Changing the text while an input method is composing would break the word, so others' changes wait.
        setComposing: (composing) => {
            if (composing) {
                held ??= [];
                return;
            }
            const waiting = held || [];
            held = null;
            waiting.forEach(receive);
        },
    };
}
