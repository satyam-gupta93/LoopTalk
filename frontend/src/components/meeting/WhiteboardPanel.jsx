import React, { useEffect, useSyncExternalStore } from "react";
import {
    AArrowDown, AArrowUp, AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bold, Copy,
    Download, Hand, MousePointer2, Redo2, SquarePen, StickyNote, Trash2, Type, Undo2, X,
} from "lucide-react";
import { BLACK_INK, inkOn, isDark } from "../../utils/whiteboardBackground";
import { PEN_COLORS, SHAPE_WIDTHS } from "../../utils/whiteboardClient";
import { downloadBoard } from "../../utils/whiteboardImage";
import { NOTE_COLORS } from "../../utils/whiteboardNotes";
import { penInfo } from "../../utils/whiteboardPens";
import { isConnector, isShape } from "../../utils/whiteboardShapes";
import WhiteboardCanvas from "./WhiteboardCanvas";
import WhiteboardColorPicker from "./WhiteboardColorPicker";
import WhiteboardEraserPicker from "./WhiteboardEraserPicker";
import WhiteboardPenPicker from "./WhiteboardPenPicker";
import WhiteboardShapePicker from "./WhiteboardShapePicker";

const ICON_BUTTON_CLASS =
    "p-2 shrink-0 rounded-full text-[#c4c7c5] hover:text-white hover:bg-[#333537] transition cursor-pointer";

const TOOL_BUTTON_CLASS =
    "w-7.5 h-7.5 @md:w-8 @md:h-8 shrink-0 flex items-center justify-center rounded-full transition cursor-pointer";
const toolButtonClass = (active) =>
    `${TOOL_BUTTON_CLASS} ${active ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#e3e3e3] hover:bg-[#333537]"}`;

// Task 24.7 — Screen pixels an arrow key moves the selection, 10 times as far with Shift.
const ARROW_KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// Task 24.9 — One button goes through these in turn.
const ALIGNMENTS = ["left", "center", "right"];
const ALIGN_ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight };

const PILL_CLASS =
    "max-w-full flex items-center gap-1.5 h-7 px-3 rounded-full bg-[#1f1f1f] text-xs! shadow-md ring-1 ring-white/20";
const PILL_BUTTON_CLASS = `${PILL_CLASS} pointer-events-auto font-medium text-[#a8c7fa] hover:bg-[#333537] transition cursor-pointer`;

// Someone is drawing where this person can't see it. Goes there when it is clicked.
const HINT_ICONS = { up: ArrowUp, down: ArrowDown, left: ArrowLeft, right: ArrowRight };
function DrawingHint({ side, name, onClick }) {
    const Icon = HINT_ICONS[side];
    return (
        <button type="button" onClick={onClick} title="Show me" className={PILL_BUTTON_CLASS}>
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{name} is drawing</span>
        </button>
    );
}

// Task 24.1 — The shared whiteboard. The drawing lives in `board` (utils/whiteboardClient.js), so closing this panel
// loses nothing. Unlike the other tools it sits beside the video, because a drawing needs the room.
// `names` are everyone's, by socket id.
export default function WhiteboardPanel({ board, meetingCode, names, canDraw, canClear, onBack, onClose }) {
    const { loaded, error, background, pattern, tool, pen, penWidths, color, width: shapeWidth, customColors, selection, editing, connectorLook, eraser: eraserType, eraserSizes, eraserShapes } = useSyncExternalStore(board.subscribe, board.getState);
    const { note: noteLook, text: textLook, canDuplicate } = useSyncExternalStore(board.subscribe, board.getLook);
    const { presenterId, following, hint } = useSyncExternalStore(board.subscribe, board.getFollowStatus);
    const presenterName = names[presenterId] || "the host";
    const hintButton = hint && <DrawingHint side={hint.side} name={names[hint.socketId] || "Someone"} onClick={board.goToHint} />;
    const dark = isDark(background);
    const eraser = { type: eraserType, size: eraserSizes[eraserType], shape: eraserShapes[eraserType] };
    // Black ink is white on a dark background.
    const inkName = (value, label) => (dark && value === BLACK_INK ? "White" : label);
    const drawingShape = isShape(tool) || isConnector(tool);
    const drawing = tool === "pen" || drawingShape;
    const shownWidth = drawingShape ? shapeWidth : penWidths[pen];
    let shownColor = drawing || tool === "text" ? color : null;
    if (textLook) shownColor = textLook.color;
    const AlignIcon = ALIGN_ICONS[textLook?.align] || AlignLeft;
    const nextAlign = ALIGNMENTS[(ALIGNMENTS.indexOf(textLook?.align) + 1) % ALIGNMENTS.length];
    // Keeps the box someone is typing in focused, so its look can be changed meanwhile.
    const keepFocus = (e) => e.preventDefault();

    useEffect(() => {
        if (!canDraw) {
            board.cancel();
            board.clearSelection();
        }
        // An old message shouldn't still be there after drawing is turned back on or the panel is reopened.
        return () => board.clearError();
    }, [board, canDraw]);
    // Closing the panel in the middle of a line or a text keeps what was drawn or written.
    useEffect(() => () => board.release(), [board]);

    useEffect(() => {
        if (!canDraw) return undefined;
        const onKeyDown = (e) => {
            if (e.altKey || e.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
            if (document.querySelector("[aria-modal='true']")) return;
            const withCtrl = e.ctrlKey || e.metaKey;
            const key = e.key.toLowerCase();
            const hasSelection = board.getState().selection.length > 0;
            if (withCtrl && !e.shiftKey && key === "z") {
                board.undo();
            } else if (withCtrl && key === (e.shiftKey ? "z" : "y")) {
                board.redo();
            } else if (!hasSelection) {
                return;
            } else if (withCtrl && key === "d") {
                if (!e.repeat) board.duplicateSelection();
            } else if (withCtrl && key === "b" && board.getLook().text) {
                board.toggleBold();
            } else if (withCtrl) {
                return;
            } else if (key === "delete" || key === "backspace") {
                board.deleteSelection();
            } else if (key === "escape") {
                board.clearSelection();
            } else if (key === "enter" && !e.target.closest?.("button, a")) {
                board.editSelection();
            } else if (ARROW_KEYS[e.key]) {
                board.nudgeSelection(...ARROW_KEYS[e.key].map((step) => step * (e.shiftKey ? 10 : 1)));
            } else {
                return;
            }
            e.preventDefault();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [board, canDraw]);

    const handleClear = () => {
        if (window.confirm("Clear the whiteboard for everyone? This can't be undone.")) board.clear();
    };
    // Task 24.3 — What is on this screen now, with any lines still being drawn.
    const handleDownload = () => {
        board.closeEditor();
        const { strokes, live } = board.getDrawing();
        downloadBoard([...strokes, ...live], meetingCode, new Date(), { background, pattern });
    };

    return (
        <section
            aria-label="Whiteboard"
            className="@container shrink-0 lg:shrink lg:flex-1 min-w-0 lg:min-h-0 mx-3 sm:mx-4 lg:mr-0 my-1 flex flex-col bg-[#1f1f1f] border border-white/10 rounded-2xl text-left"
        >
            <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 px-3 sm:px-4 py-2">
                <div className="flex items-center gap-1 min-w-0">
                    <button type="button" onClick={onBack} aria-label="Back to meeting tools" title="Back" className={`${ICON_BUTTON_CLASS} -ml-1`}>
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <h2 className="text-lg font-medium text-[#e3e3e3]">Whiteboard</h2>
                </div>
                <div className="flex items-center ml-auto -mr-1 @min-[65rem]:order-last @min-[65rem]:ml-0">
                    <button type="button" onClick={handleDownload} disabled={!loaded} aria-label="Download as PNG" title="Download as PNG" className={`${ICON_BUTTON_CLASS} disabled:opacity-40 disabled:pointer-events-none`}>
                        <Download className="w-5 h-5" />
                    </button>
                    <button type="button" onClick={onClose} aria-label="Close whiteboard" className={ICON_BUTTON_CLASS}>
                        <X className="w-5 h-5" />
                    </button>
                </div>
                {canDraw ? (
                    <div className="w-full @min-[65rem]:w-auto @min-[65rem]:mx-auto flex flex-wrap items-center gap-x-3 gap-y-1">
                        <div role="group" aria-label="Colour" onMouseDown={keepFocus} className="flex items-center @md:gap-1">
                            {PEN_COLORS.map(({ value, label }) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => board.setPen({ color: value })}
                                    aria-label={inkName(value, label)}
                                    aria-pressed={shownColor === value}
                                    title={inkName(value, label)}
                                    className={`p-0.5 @md:p-1 rounded-full border-2 transition cursor-pointer ${shownColor === value ? "border-[#a8c7fa]" : "border-transparent hover:border-[#444746]"}`}
                                >
                                    <span className="block w-5 h-5 rounded-full border border-white/50" style={{ backgroundColor: inkOn(value, dark) }} />
                                </button>
                            ))}
                            <WhiteboardColorPicker
                                shownColor={shownColor}
                                penColor={color}
                                customColors={customColors}
                                onPick={(value) => board.setPen({ color: value })}
                                onStartCustom={board.startCustomColor}
                                onCustom={board.setCustomColor}
                            />
                        </div>
                        <div role="group" aria-label="Line width" className="flex items-center gap-0.5 @md:gap-1 @xl:pl-3 @xl:border-l border-[#444746]">
                            {SHAPE_WIDTHS.map(({ value: size, label }, i) => {
                                const value = drawingShape ? size : penInfo(pen).sizes[i];
                                return (
                                    <button
                                        key={label}
                                        type="button"
                                        onClick={() => board.setPen({ width: value })}
                                        aria-label={label}
                                        aria-pressed={drawing && shownWidth === value}
                                        title={label}
                                        className={toolButtonClass(drawing && shownWidth === value)}
                                    >
                                        <span className="block rounded-full bg-current" style={{ width: size + 2, height: size + 2 }} />
                                    </button>
                                );
                            })}
                        </div>
                        <div role="group" aria-label="Tools" className="relative flex flex-wrap items-center gap-px @md:gap-1 @min-[69rem]:gap-2.5 @xl:pl-3 @xl:border-l border-[#444746]">
                            <button
                                type="button"
                                onClick={() => board.setTool(tool === "select" ? "pen" : "select")}
                                aria-label="Select"
                                aria-pressed={tool === "select"}
                                title="Select, move and resize"
                                className={toolButtonClass(tool === "select")}
                            >
                                <MousePointer2 className="w-4 h-4" />
                            </button>
                            <WhiteboardPenPicker
                                tool={tool}
                                pen={pen}
                                width={penWidths[pen]}
                                color={color}
                                background={background}
                                onPick={board.setPenType}
                                onWidth={(value) => board.setPen({ width: value })}
                                buttonClass={toolButtonClass}
                            />
                            <WhiteboardShapePicker
                                tool={tool}
                                connectorLook={connectorLook}
                                onPick={board.setTool}
                                onPickConnector={board.setConnector}
                                buttonClass={toolButtonClass}
                            />
                            <button
                                type="button"
                                onClick={() => board.setTool(tool === "note" ? "pen" : "note")}
                                aria-label="Sticky note"
                                aria-pressed={tool === "note"}
                                title="Sticky note"
                                className={toolButtonClass(tool === "note")}
                            >
                                <StickyNote className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => board.setTool(tool === "text" ? "pen" : "text")}
                                aria-label="Text"
                                aria-pressed={tool === "text"}
                                title="Text"
                                className={toolButtonClass(tool === "text")}
                            >
                                <Type className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => board.setTool(tool === "hand" ? "pen" : "hand")}
                                aria-label="Move around"
                                aria-pressed={tool === "hand"}
                                title="Move around"
                                className={toolButtonClass(tool === "hand")}
                            >
                                <Hand className="w-4 h-4" />
                            </button>
                            <WhiteboardEraserPicker
                                tool={tool}
                                eraser={eraser}
                                background={background}
                                onPick={board.setEraser}
                                onSize={board.setEraserSize}
                                onShape={board.setEraserShape}
                                buttonClass={toolButtonClass}
                            />
                            <button type="button" onClick={board.undo} aria-label="Undo my last change" title="Undo my last change (Ctrl+Z)" className={toolButtonClass(false)}>
                                <Undo2 className="w-4 h-4" />
                            </button>
                            <button type="button" onClick={board.redo} aria-label="Redo my last undone change" title="Redo (Ctrl+Y or Ctrl+Shift+Z)" className={toolButtonClass(false)}>
                                <Redo2 className="w-4 h-4" />
                            </button>
                            {canClear && (
                                <button type="button" onClick={handleClear} aria-label="Clear the whiteboard" title="Clear the whiteboard" className={toolButtonClass(false)}>
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    </div>
                ) : (
                    <p className="w-full @min-[65rem]:w-auto @min-[65rem]:ml-auto text-xs text-[#c4c7c5]">Only the host can draw.</p>
                )}
            </div>

            <div className="lg:flex-1 lg:min-h-0 px-3 sm:px-4 pb-3 sm:pb-4">
                <div className="relative w-full aspect-[4/3] max-h-[40vh] lg:aspect-auto lg:max-h-none lg:h-full">
                    <WhiteboardCanvas
                        board={board}
                        canDraw={canDraw}
                        loaded={loaded}
                        tool={tool}
                        eraser={eraser}
                        editing={editing}
                        background={background}
                        pattern={pattern}
                    />
                    {canDraw && selection.length > 0 && (
                        <div
                            role="group"
                            aria-label="Selection"
                            onMouseDown={keepFocus}
                            // On a narrow board the buttons for notes and text don't fit beside the zoom controls.
                            className={`absolute left-2 max-w-[calc(100%-1rem)] flex flex-wrap items-center rounded-[1.25rem] bg-[#1f1f1f] p-0.5 shadow-md ring-1 ring-white/20 ${noteLook || textLook ? "bottom-12 @3xl:bottom-2" : "bottom-2"}`}
                        >
                            {noteLook && (
                                <div role="group" aria-label="Note colour" className="flex items-center mr-0.5 pr-0.5 border-r border-[#444746]">
                                    {NOTE_COLORS.map(({ value, label }) => (
                                        <button
                                            key={value}
                                            type="button"
                                            onClick={() => board.setNoteColor(value)}
                                            aria-label={`${label} note`}
                                            aria-pressed={noteLook.color === value}
                                            title={label}
                                            className={`p-0.5 rounded-full border-2 transition cursor-pointer ${noteLook.color === value ? "border-[#a8c7fa]" : "border-transparent hover:border-[#444746]"}`}
                                        >
                                            <span className="block w-5 h-5 rounded-full" style={{ backgroundColor: value }} />
                                        </button>
                                    ))}
                                </div>
                            )}
                            {textLook && (
                                <div role="group" aria-label="Text look" className="flex items-center mr-0.5 pr-0.5 border-r border-[#444746]">
                                    <button type="button" onClick={() => board.changeFontSize(-1)} disabled={!textLook.canShrink} aria-label="Smaller text" title="Smaller text" className={`${toolButtonClass(false)} disabled:opacity-40 disabled:pointer-events-none`}>
                                        <AArrowDown className="w-4 h-4" />
                                    </button>
                                    <button type="button" onClick={() => board.changeFontSize(1)} disabled={!textLook.canGrow} aria-label="Larger text" title="Larger text" className={`${toolButtonClass(false)} disabled:opacity-40 disabled:pointer-events-none`}>
                                        <AArrowUp className="w-4 h-4" />
                                    </button>
                                    <button type="button" onClick={board.toggleBold} aria-label="Bold" aria-pressed={textLook.bold} title="Bold (Ctrl+B)" className={toolButtonClass(textLook.bold)}>
                                        <Bold className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => board.setAlign(nextAlign)}
                                        aria-label={`Alignment: ${textLook.align || "mixed"}. Change to ${nextAlign}`}
                                        title={`Align ${nextAlign}`}
                                        className={toolButtonClass(false)}
                                    >
                                        <AlignIcon className="w-4 h-4" />
                                    </button>
                                </div>
                            )}
                            {(noteLook || textLook) && selection.length === 1 && !editing && (
                                <button type="button" onClick={board.editSelection} aria-label="Edit text" title="Edit text (Enter or double-click)" className={toolButtonClass(false)}>
                                    <SquarePen className="w-4 h-4" />
                                </button>
                            )}
                            {canDuplicate && (
                                <button type="button" onClick={board.duplicateSelection} aria-label="Duplicate" title="Duplicate (Ctrl+D)" className={toolButtonClass(false)}>
                                    <Copy className="w-4 h-4" />
                                </button>
                            )}
                            <button type="button" onClick={board.deleteSelection} aria-label="Delete" title="Delete (Del)" className={toolButtonClass(false)}>
                                <Trash2 className="w-4 h-4" />
                            </button>
                        </div>
                    )}
                    {!loaded && (
                        <p className="absolute inset-0 flex items-center justify-center text-sm text-[#5f6368] pointer-events-none">
                            Loading whiteboard...
                        </p>
                    )}
                    <div className="absolute top-2 inset-x-2 flex flex-col items-center gap-1 pointer-events-none">
                        {presenterId && following && (
                            <p className={`${PILL_CLASS} self-start text-[#e3e3e3]`}>
                                <span className="truncate">Following {presenterName}</span>
                            </p>
                        )}
                        {presenterId && !following && (
                            <button type="button" onClick={board.followPresenter} title={`See what ${presenterName} sees`} className={`${PILL_BUTTON_CLASS} self-start`}>
                                Follow host
                            </button>
                        )}
                        {hint?.side === "up" && hintButton}
                        {canDraw && error && (
                            <p role="alert" className="max-w-[90%] px-3 py-1.5 rounded-lg bg-[#1f1f1f] ring-1 ring-white/20 text-xs text-[#f28b82]">
                                {error}
                            </p>
                        )}
                    </div>
                    {/* Above the zoom controls, and above the selection's buttons when those are there too. */}
                    {hint?.side === "down" && (
                        <div className={`absolute inset-x-2 flex justify-center pointer-events-none ${canDraw && (noteLook || textLook) ? "bottom-24" : "bottom-12"}`}>
                            {hintButton}
                        </div>
                    )}
                    {(hint?.side === "left" || hint?.side === "right") && (
                        <div className={`absolute inset-x-2 top-1/2 -translate-y-1/2 flex pointer-events-none ${hint.side === "right" ? "justify-end" : ""}`}>
                            {hintButton}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
