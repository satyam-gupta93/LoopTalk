import React, { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, EllipsisVertical, Pencil, Plus, Trash2, X } from "lucide-react";
import { cleanText, isBlank } from "../../utils/polls";

// The server enforces the same limits (backend/src/utils/agenda.js).
const MAX_AGENDA_ITEMS = 30;
const MAX_ITEM_LENGTH = 200;
const FIELD_CLASS =
    "h-9 rounded-lg bg-[#1b1b1b] border border-[#444746] focus:border-[#a8c7fa] text-sm text-[#e3e3e3] placeholder-[#9aa0a6] focus:outline-none";
const SMALL_BUTTON_CLASS =
    "w-8 h-8 shrink-0 flex items-center justify-center rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed";

// Used to add an item and to edit one. `onSubmit` resolves to true once the server has accepted it.
function ItemForm({ item, onSubmit, onCancel }) {
    const [text, setText] = useState(item?.text || "");
    const [minutes, setMinutes] = useState(item?.minutes ? String(item.minutes) : "");
    const [busy, setBusy] = useState(false);
    const textRef = useRef(null);

    const submit = async (e) => {
        e.preventDefault();
        if (busy || isBlank(text)) return;
        setBusy(true);
        const accepted = await onSubmit({ text: cleanText(text), minutes: minutes === "" ? null : Number(minutes) });
        setBusy(false);
        if (accepted && !item) {
            setText("");
            setMinutes("");
            textRef.current?.focus();
        }
    };

    return (
        <form
            onSubmit={submit}
            onKeyDown={(e) => {
                if (e.key === "Escape" && onCancel && !e.nativeEvent.isComposing) onCancel();
            }}
            className="flex items-center gap-1.5"
        >
            <input
                ref={textRef}
                type="text"
                value={text}
                maxLength={MAX_ITEM_LENGTH}
                readOnly={busy}
                autoFocus={Boolean(item)}
                onChange={(e) => setText(e.target.value)}
                aria-label="Agenda item"
                placeholder="Add an agenda item"
                className={`${FIELD_CLASS} min-w-0 flex-1 px-3`}
            />
            <input
                type="text"
                inputMode="numeric"
                value={minutes}
                maxLength={3}
                readOnly={busy}
                onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ""))}
                aria-label="Time in minutes, optional"
                title="Time in minutes, optional"
                placeholder="Min"
                className={`${FIELD_CLASS} w-12 px-1 text-center tabular-nums`}
            />
            <button type="submit" disabled={busy || isBlank(text)} aria-label={item ? "Save item" : "Add item"} title={item ? "Save" : "Add"} className={SMALL_BUTTON_CLASS}>
                {item ? <Check className="w-4 h-4" /> : <Plus className="w-5 h-5" />}
            </button>
            {onCancel && (
                <button type="button" onClick={onCancel} aria-label="Cancel editing" title="Cancel" className={SMALL_BUTTON_CLASS}>
                    <X className="w-4 h-4" />
                </button>
            )}
        </form>
    );
}

// Task 23.2 — The meeting's agenda, above the notes. Host and co-hosts manage it; others may only tick items.
export default function AgendaSection({ agenda, canManage, canTick, onSend }) {
    const [openId, setOpenId] = useState(null); // the item whose buttons are showing
    const [editingId, setEditingId] = useState(null);
    const [error, setError] = useState("");

    const send = async (event, payload) => {
        setError("");
        const res = await onSend(event, payload);
        if (!res.ok) setError(res.message);
        return res.ok;
    };

    const actionsFor = (item, index) => [
        {
            label: "Move up",
            icon: <ArrowUp className="w-4 h-4" />,
            disabled: index === 0,
            onClick: () => send("move-agenda-item", { itemId: item.id, direction: "up" }),
        },
        {
            label: "Move down",
            icon: <ArrowDown className="w-4 h-4" />,
            disabled: index === agenda.length - 1,
            onClick: () => send("move-agenda-item", { itemId: item.id, direction: "down" }),
        },
        { label: "Edit", icon: <Pencil className="w-4 h-4" />, onClick: () => setEditingId(item.id) },
        {
            label: "Remove",
            icon: <Trash2 className="w-4 h-4" />,
            onClick: () => send("remove-agenda-item", { itemId: item.id }),
        },
    ];

    return (
        <section aria-label="Agenda" className="max-h-[max(50%,14rem)] shrink-0 flex flex-col rounded-2xl bg-[#282a2c]">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
                <h3 className="text-sm font-medium text-[#e3e3e3]">Agenda</h3>
                <span className="text-xs text-[#9aa0a6] tabular-nums">
                    {agenda.length > 0 ? `${agenda.filter((item) => item.done).length} of ${agenda.length} done` : !canManage && "No agenda yet"}
                </span>
            </div>

            {agenda.length > 0 && (
                <ul className="min-h-0 overflow-y-auto px-2 pb-2">
                    {agenda.map((item, index) => (
                        <li key={item.id} className="px-2 py-1">
                            {canManage && editingId === item.id ? (
                                <ItemForm
                                    item={item}
                                    onSubmit={async (values) => {
                                        const accepted = await send("edit-agenda-item", { itemId: item.id, ...values });
                                        if (accepted) setEditingId(null);
                                        return accepted;
                                    }}
                                    onCancel={() => setEditingId(null)}
                                />
                            ) : (
                                <>
                                    <div className="flex items-start gap-2">
                                        <label className={`min-w-0 flex-1 flex items-start gap-3 py-1.5 ${canTick ? "cursor-pointer" : ""}`}>
                                            <input
                                                type="checkbox"
                                                checked={item.done}
                                                disabled={!canTick}
                                                onChange={() => send("tick-agenda-item", { itemId: item.id, done: !item.done })}
                                                className="mt-0.5 w-4 h-4 shrink-0 scheme-dark accent-[#a8c7fa] cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className={`min-w-0 text-sm [overflow-wrap:anywhere] ${item.done ? "line-through text-[#9aa0a6]" : "text-[#e3e3e3]"}`}>
                                                {item.text}
                                            </span>
                                        </label>
                                        {item.minutes && (
                                            <span className="mt-1.5 shrink-0 text-xs leading-5 text-[#9aa0a6] tabular-nums">{item.minutes} min</span>
                                        )}
                                        {canManage && (
                                            <button
                                                type="button"
                                                onClick={() => setOpenId(openId === item.id ? null : item.id)}
                                                aria-expanded={openId === item.id}
                                                aria-label={`Options for ${item.text}`}
                                                title="Options"
                                                className={SMALL_BUTTON_CLASS}
                                            >
                                                <EllipsisVertical className="w-4 h-4" />
                                            </button>
                                        )}
                                    </div>
                                    {canManage && openId === item.id && (
                                        <div className="pl-6 flex items-center gap-1">
                                            {actionsFor(item, index).map(({ label, icon, disabled, onClick }) => (
                                                <button key={label} type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={SMALL_BUTTON_CLASS}>
                                                    {icon}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {(canManage || error) && (
                <div className={`px-3 pb-3 ${agenda.length > 0 ? "pt-2" : ""}`}>
                    {error && <p role="alert" className="mb-2 px-1 text-xs text-[#f28b82]">{error}</p>}
                    {canManage && agenda.length < MAX_AGENDA_ITEMS && (
                        <ItemForm onSubmit={(values) => send("add-agenda-item", values)} />
                    )}
                    {canManage && agenda.length >= MAX_AGENDA_ITEMS && (
                        <p className="px-1 text-xs text-[#9aa0a6]">The agenda is full ({MAX_AGENDA_ITEMS} items).</p>
                    )}
                </div>
            )}
        </section>
    );
}
