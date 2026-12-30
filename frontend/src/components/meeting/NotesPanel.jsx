import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { ArrowLeft, X } from "lucide-react";
import { MAX_NOTES_LENGTH } from "../../utils/notesClient";
import { findChange, movePosition } from "../../utils/textChange";
import AgendaSection from "./AgendaSection";

const ICON_BUTTON_CLASS =
    "p-2 shrink-0 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer";

// Puts new text in the editor and keeps the cursor and scroll position where the person left them.
const showText = (area, text) => {
    if (area.value === text) return;
    const { selectionStart, selectionEnd, selectionDirection, scrollTop } = area;
    const change = findChange(area.value, text);
    area.value = text;
    // Safari moves the focus to a field when its selection is set.
    if (document.activeElement === area) {
        area.setSelectionRange(movePosition(selectionStart, change), movePosition(selectionEnd, change), selectionDirection);
    }
    area.scrollTop = scrollTop;
};

// Task 23.1 — One set of plain-text notes for the meeting. The text itself lives in `notes` (utils/notesClient.js),
// so closing this panel loses nothing.
// Task 23.2 — The agenda sits above it. `canEdit` also decides who may tick agenda items.
export default function NotesPanel({ notes, agenda, canManage, canEdit, onSend, onBack, onClose }) {
    const { text, error, loaded } = useSyncExternalStore(notes.subscribe, notes.getState);
    const areaRef = useRef(null);

    // Written straight to the field, so a change can't land between typing a letter and the next render.
    useLayoutEffect(() => {
        const show = () => showText(areaRef.current, notes.getState().text);
        show();
        const unsubscribe = notes.subscribe(show);
        return () => {
            unsubscribe();
            notes.setComposing(false);
        };
    }, [notes]);

    // An old message shouldn't still be there after editing is turned back on or the panel is reopened.
    useEffect(() => () => notes.clearError(), [notes, canEdit]);

    const message = canEdit ? error : "Only the host can edit notes.";
    return (
        <div className="fixed right-4 top-14 bottom-[4.25rem] sm:bottom-[5rem] w-96 max-w-[calc(100vw-2rem)] bg-[#1f1f1f] border border-white/10 rounded-2xl shadow-2xl flex flex-col z-50 text-left">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
                <div className="flex items-center gap-1 min-w-0">
                    <button type="button" onClick={onBack} aria-label="Back to meeting tools" title="Back" className={`${ICON_BUTTON_CLASS} -ml-2`}>
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <h2 className="text-lg font-medium text-[#e3e3e3]">Notes</h2>
                </div>
                <button type="button" onClick={onClose} aria-label="Close notes" className={ICON_BUTTON_CLASS}>
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col px-4 pb-4">
                <AgendaSection agenda={agenda} canManage={canManage} canTick={canEdit} onSend={onSend} />
                <textarea
                    ref={areaRef}
                    readOnly={!canEdit || !loaded}
                    onChange={(e) => notes.edit(e.target.value, e.target.selectionEnd)}
                    onCompositionStart={() => notes.setComposing(true)}
                    onCompositionEnd={() => notes.setComposing(false)}
                    aria-label="Meeting notes"
                    placeholder={!loaded ? "Loading notes..." : canEdit ? "Write notes for everyone" : "No notes yet"}
                    className={`mt-3 flex-1 min-h-24 w-full px-4 py-3 rounded-2xl bg-[#282a2c] border border-transparent text-sm leading-relaxed text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none resize-none ${canEdit ? "focus:border-[#a8c7fa]" : ""}`}
                />
                <div className="mt-2 px-1 flex items-start justify-between gap-3 text-xs text-[#9aa0a6]">
                    {message ? (
                        <p role={canEdit ? "alert" : undefined} className={canEdit ? "text-[#f28b82]" : "text-[#c4c7c5]"}>{message}</p>
                    ) : (
                        <p>Everyone in the meeting can see these notes.</p>
                    )}
                    <span className="shrink-0 tabular-nums">
                        {text.length.toLocaleString("en-US")}/{MAX_NOTES_LENGTH.toLocaleString("en-US")}
                    </span>
                </div>
            </div>
        </div>
    );
}
