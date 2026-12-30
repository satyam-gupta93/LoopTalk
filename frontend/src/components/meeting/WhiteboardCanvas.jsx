import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Grid3x3, Maximize, Minus, Plus } from "lucide-react";
import useElementSize from "../../hooks/useElementSize";
import { isDark } from "../../utils/whiteboardBackground";
import { BOARD_LIMIT, HOME_AREA, areaOf, changedArea, drawPattern, drawStroke, drawingArea, isInArea } from "../../utils/whiteboardDraw";
import { drawLasso, eraserBox } from "../../utils/whiteboardEraser";
import { drawEditors, drawSelection } from "../../utils/whiteboardSelection";
import { MAX_ZOOM, MIN_ZOOM, fitArea, nextZoom, panBy, toBoardPoint, zoomTo } from "../../utils/whiteboardView";
import WhiteboardBackgroundPicker from "./WhiteboardBackgroundPicker";
import WhiteboardEraserShape from "./WhiteboardEraserShape";
import WhiteboardTextEditor from "./WhiteboardTextEditor";

// How close to something the select tool has to be, and to a handle for resizing. Fingers are less exact.
const MOUSE_REACH_PX = { reach: 6, handleReach: 10 };
const TOUCH_REACH_PX = { reach: 14, handleReach: 22 };

// A finger has to move this far, or lift, before it draws. Until then it may be the first finger of a pinch.
const TOUCH_START_PX = 4;
// A second finger this soon after the first means a pinch, so the line that was started is dropped.
const PINCH_START_MS = 300;

const VIEW_BUTTON_CLASS =
    "h-8 min-w-8 flex items-center justify-center rounded-full disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer";
const ZOOM_BUTTON_CLASS = `${VIEW_BUTTON_CLASS} text-[#e3e3e3] hover:bg-[#333537]`;

const prepareCanvas = (canvas, { width, height }) => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    return canvas.getContext("2d");
};
const clearCanvas = (ctx) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
};
const distance = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
const middle = ([ax, ay], [bx, by]) => [(ax + bx) / 2, (ay + by) / 2];

// Task 24.4 — The board itself, as big as its container. Everyone can move around it on their own: the wheel scrolls,
// Ctrl + wheel or a pinch zooms, and dragging pans with the hand tool, the middle button, two fingers, or in view-only.
// `eraser` is the { type, size, shape } of the chosen one.
export default function WhiteboardCanvas({ board, canDraw, loaded, tool, eraser, editing, background, pattern }) {
    const [areaRef, area] = useElementSize();
    const { width, height } = area;
    const size = useMemo(() => ({ width, height }), [width, height]);
    const chosenView = useSyncExternalStore(board.subscribe, board.getView);
    const startView = useMemo(() => fitArea(HOME_AREA, size), [size]);
    const view = chosenView || startView;
    const strokesRef = useRef(null);
    const highlightRef = useRef(null);
    const liveRef = useRef(null);
    const pointersRef = useRef(new Map()); // where each finger or the mouse is, by pointer id
    const gestureRef = useRef(null); // { type: "touch" | "draw" | "pan" | "pinch" | "done", ... }

    const dark = isDark(background);
    const showGrid = pattern === "grid";
    const panning = !canDraw || tool === "hand";
    const selecting = !panning && tool === "select";
    // The eraser follows the pointer in its real size, which is more than browsers allow for a cursor. The lasso has none.
    const eraserRef = useRef(null);
    const showsEraser = !panning && tool === "eraser" && eraser.type !== "lasso";
    const [selectCursor, setSelectCursor] = useState("default"); // changes over things that can be moved or resized

    useEffect(() => {
        board.open();
        return board.close;
    }, [board]);
    useEffect(() => {
        if (width > 0 && height > 0) board.setSize({ width, height });
    }, [board, width, height]);

    // Opens on what the host sees, or else on everything drawn so far. The view is kept while the panel is closed.
    useEffect(() => {
        if (!loaded || width === 0 || height === 0 || board.getView()) return;
        const { strokes, live } = board.getDrawing();
        board.openView(fitArea(drawingArea([...strokes, ...live]), size));
    }, [board, loaded, size, width, height]);

    // Finished strokes are only drawn again when the view changes, or where some were changed or removed; new ones are added
    // on top.
    // Lines still being drawn have their own canvas, and highlighters one that only darkens what is under it, or lightens
    // it on a dark background, so nothing changes when they are finished.
    useEffect(() => {
        if (width === 0 || height === 0) return;
        const strokesCtx = prepareCanvas(strokesRef.current, size);
        const highlightCtx = prepareCanvas(highlightRef.current, size);
        const liveCtx = prepareCanvas(liveRef.current, size);
        let spareCtx = null; // only made when it is needed
        let drawn = null;
        let drawnView = null;
        let drawnCount = 0;
        let frame = 0;
        const paint = () => {
            frame = 0;
            const { strokes, live } = board.getDrawing();
            const current = board.getView() || startView;
            const ratio = strokesCtx.canvas.width / width;
            const scale = ratio * current.zoom;
            const [left, top] = toBoardPoint(current, size, [0, 0]);
            const [right, bottom] = toBoardPoint(current, size, [width, height]);
            const visible = { left, top, right, bottom };
            const setBoardUnits = (ctx) => ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
            const drawFrom = (ctx, first, area) => {
                for (let i = first; i < strokes.length; i += 1) {
                    if (isInArea(strokes[i], area)) drawStroke(ctx, strokes[i], 1 / scale, dark);
                }
            };
            // The background and all strokes that are at least partly in the area.
            const drawAll = (ctx, area) => {
                clearCanvas(ctx);
                setBoardUnits(ctx);
                ctx.fillStyle = background;
                ctx.fillRect(-BOARD_LIMIT, -BOARD_LIMIT, BOARD_LIMIT * 2, BOARD_LIMIT * 2);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                drawPattern(ctx, visible, current.zoom, ratio, pattern, background);
                setBoardUnits(ctx);
                drawFrom(ctx, 0, area);
            };
            // Drawn beside the board and copied from there, because lines get slightly different edges when only a part of
            // them is drawn.
            const repaint = (area) => {
                const { width: endOfRow, height: endOfColumn } = strokesCtx.canvas;
                const x = Math.max(Math.floor((area.left - left) * scale) - 2, 0);
                const y = Math.max(Math.floor((area.top - top) * scale) - 2, 0);
                const w = Math.min(Math.ceil((area.right - left) * scale) + 2, endOfRow) - x;
                const h = Math.min(Math.ceil((area.bottom - top) * scale) + 2, endOfColumn) - y;
                if (!(w > 0 && h > 0)) return;
                spareCtx ??= prepareCanvas(document.createElement("canvas"), size);
                const pixel = 1 / scale;
                drawAll(spareCtx, {
                    left: left + x * pixel - pixel, top: top + y * pixel - pixel,
                    right: left + (x + w) * pixel + pixel, bottom: top + (y + h) * pixel + pixel,
                });
                strokesCtx.setTransform(1, 0, 0, 1, 0, 0);
                strokesCtx.clearRect(x, y, w, h);
                strokesCtx.drawImage(spareCtx.canvas, x, y, w, h, x, y, w, h);
            };
            if (!drawn || current !== drawnView) {
                drawAll(strokesCtx, visible);
            } else if (strokes !== drawn) {
                const changed = changedArea(drawn.slice(0, drawnCount), strokes);
                if (changed) repaint(changed);
            } else {
                setBoardUnits(strokesCtx);
                drawFrom(strokesCtx, drawnCount, visible);
            }
            drawn = strokes;
            drawnView = current;
            drawnCount = strokes.length;
            [highlightCtx, liveCtx].forEach((ctx) => {
                clearCanvas(ctx);
                setBoardUnits(ctx);
            });
            live.forEach((stroke) => drawStroke(stroke.pen === "highlighter" ? highlightCtx : liveCtx, stroke, 1 / scale, dark));
            drawEditors(liveCtx, board.getEditors(), 1 / current.zoom);
            const selection = board.getSelection();
            if (selection) drawSelection(liveCtx, selection, 1 / current.zoom);
            const lasso = board.getLasso();
            if (lasso) drawLasso(liveCtx, lasso, 1 / current.zoom);
        };
        // The font may have loaded while the board was closed.
        board.placeConnectors();
        paint();
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(paint);
        };
        const unsubscribe = board.subscribe(schedule);
        // Task 24.8 — The text was drawn with another font until now.
        const handleFont = () => {
            board.placeConnectors();
            drawn = null;
            schedule();
        };
        document.fonts.addEventListener("loadingdone", handleFont);
        return () => {
            unsubscribe();
            document.fonts.removeEventListener("loadingdone", handleFont);
            cancelAnimationFrame(frame);
        };
    }, [board, size, width, height, startView, pattern, background, dark]);

    // React's own wheel handler can't stop the browser from zooming the whole page. The whole area listens, so it also
    // works over text that is being written.
    useEffect(() => {
        const canvas = liveRef.current;
        const container = canvas.parentElement;
        const handleWheel = (e) => {
            e.preventDefault();
            const unit = e.deltaMode === 1 ? 16 : 1; // Firefox counts in lines
            const current = board.getView() || startView;
            if (e.ctrlKey || e.metaKey) {
                const rect = canvas.getBoundingClientRect();
                // Limited, because one notch of a mouse wheel is far more than one step of a trackpad pinch.
                const amount = Math.min(Math.max(e.deltaY * unit, -25), 25);
                const at = [e.clientX - rect.left, e.clientY - rect.top];
                board.setView(zoomTo(current, size, current.zoom * Math.exp(-amount * 0.01), at));
                return;
            }
            const sideways = e.shiftKey && e.deltaX === 0;
            board.setView(panBy(current, -(sideways ? e.deltaY : e.deltaX) * unit, sideways ? 0 : -e.deltaY * unit));
        };
        container.addEventListener("wheel", handleWheel, { passive: false });
        return () => container.removeEventListener("wheel", handleWheel);
    }, [board, size, startView]);

    // Task 24.6 — Pressing or letting go of Shift changes the shape at once, without waiting for the mouse to move.
    useEffect(() => {
        const handleShift = (e) => {
            if (e.key !== "Shift" || e.repeat || gestureRef.current?.type !== "draw") return;
            const [position] = pointersRef.current.values();
            board.moveTo(...toBoardPoint(board.getView() || startView, size, position), e.type === "keydown");
        };
        document.addEventListener("keydown", handleShift);
        document.addEventListener("keyup", handleShift);
        return () => {
            document.removeEventListener("keydown", handleShift);
            document.removeEventListener("keyup", handleShift);
        };
    }, [board, size, startView]);

    const positionOf = (event) => {
        const rect = liveRef.current.getBoundingClientRect();
        return [event.clientX - rect.left, event.clientY - rect.top];
    };
    // Read when needed: several events can arrive before the next render.
    const currentView = () => board.getView() || startView;
    const reachOf = (e) => {
        const { reach, handleReach } = e.pointerType === "touch" ? TOUCH_REACH_PX : MOUSE_REACH_PX;
        return { reach: reach / currentView().zoom, handleReach: handleReach / currentView().zoom };
    };
    // Without a position it is hidden. It isn't kept in React, because it changes with every movement.
    const moveEraser = (position) => {
        const style = eraserRef.current?.style;
        if (!style) return;
        style.visibility = position ? "visible" : "";
        if (position) style.translate = `${position[0]}px ${position[1]}px`;
    };
    const beginDrawing = (position, e) => {
        gestureRef.current = { type: "draw", startedAt: Date.now() };
        const [x, y] = toBoardPoint(currentView(), size, position);
        if (selecting) board.startSelecting(x, y, reachOf(e), e.shiftKey);
        else if (tool === "eraser") board.startErasing(x, y);
        else board.startStroke(x, y);
    };

    const handlePointerDown = (e) => {
        if (e.button !== 0 && e.button !== 1) return;
        const pointers = pointersRef.current;
        const position = positionOf(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, position);

        if (pointers.size === 2) {
            const gesture = gestureRef.current;
            if (gesture?.type === "draw") {
                if (Date.now() - gesture.startedAt < PINCH_START_MS) board.cancel();
                else board.release();
            }
            gestureRef.current = { type: "pinch" };
            moveEraser(null);
        } else if (pointers.size === 1) {
            if (panning || e.button === 1) gestureRef.current = { type: "pan" };
            else if (e.pointerType === "touch") gestureRef.current = { type: "touch", from: position };
            else beginDrawing(position, e);
        }
    };
    const handlePointerMove = (e) => {
        const pointers = pointersRef.current;
        const before = pointers.get(e.pointerId);
        const position = positionOf(e);
        // A finger that isn't erasing yet may be about to pinch.
        if (e.pointerType !== "touch") moveEraser(position);
        if (selecting && pointers.size === 0) {
            setSelectCursor(board.getCursor(...toBoardPoint(currentView(), size, position), reachOf(e)));
        }
        if (!before || !gestureRef.current) return;

        if (gestureRef.current.type === "pinch") {
            const [a, b] = [...pointers.values()];
            pointers.set(e.pointerId, position);
            const [nextA, nextB] = [...pointers.values()];
            const zoom = currentView().zoom * (distance(nextA, nextB) / Math.max(distance(a, b), 1));
            board.setView(zoomTo(currentView(), size, zoom, middle(a, b), middle(nextA, nextB)));
            return;
        }
        pointers.set(e.pointerId, position);
        if (gestureRef.current.type === "pan") {
            board.setView(panBy(currentView(), position[0] - before[0], position[1] - before[1]));
            return;
        }
        if (gestureRef.current.type === "touch") {
            if (distance(gestureRef.current.from, position) < TOUCH_START_PX) return;
            beginDrawing(gestureRef.current.from, e);
        }
        if (gestureRef.current.type === "draw") {
            moveEraser(position);
            // Browsers bundle fast movements into one event; the points in between keep curves smooth.
            const events = e.nativeEvent.getCoalescedEvents?.() || [];
            (events.length > 0 ? events : [e]).forEach((event) =>
                board.moveTo(...toBoardPoint(currentView(), size, positionOf(event)), e.shiftKey, event.timeStamp)
            );
        }
    };
    const handlePointerEnd = (e) => {
        const pointers = pointersRef.current;
        if (!pointers.delete(e.pointerId)) return;
        const gesture = gestureRef.current;
        // A tap draws a dot, or erases what is under it.
        if (gesture?.type === "touch" && e.type === "pointerup") beginDrawing(gesture.from, e);
        if (gestureRef.current?.type === "draw") board.release();
        if (e.pointerType === "touch") moveEraser(null);
        // After a pinch, the finger that is still down does nothing until it is lifted.
        if (pointers.size === 0) gestureRef.current = null;
        else if (pointers.size === 1) gestureRef.current = { type: "done" };
    };

    const zoomBy = (direction) => board.setView(zoomTo(view, size, nextZoom(view.zoom, direction)));
    const handleFit = () => {
        const { strokes, live } = board.getDrawing();
        board.setView(fitArea(areaOf([...strokes, ...live]) || HOME_AREA, size));
    };

    const cursor = panning ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair";
    let cursorStyle;
    if (selecting) cursorStyle = { cursor: selectCursor };
    else if (!panning && tool === "text") cursorStyle = { cursor: "text" };
    else if (showsEraser) cursorStyle = { cursor: "none" };

    return (
        <div className="relative w-full h-full">
            <div ref={areaRef} className="relative isolate w-full h-full rounded-lg overflow-clip bg-[#c4c7c5]">
                <canvas ref={strokesRef} className="absolute inset-0 w-full h-full" />
                <canvas ref={highlightRef} className={`absolute inset-0 w-full h-full ${dark ? "mix-blend-screen" : "mix-blend-multiply"}`} />
                <canvas
                    ref={liveRef}
                    aria-label={canDraw ? "Whiteboard, draw here" : "Whiteboard"}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerEnd}
                    onPointerLeave={() => moveEraser(null)}
                    // Without this, pressing the wheel starts the browser's own scrolling.
                    onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                    className={`absolute inset-0 w-full h-full select-none touch-none ${cursor}`}
                    style={cursorStyle}
                />
                {showsEraser && (
                    <div ref={eraserRef} className="absolute top-0 left-0 invisible pointer-events-none">
                        <WhiteboardEraserShape box={eraserBox(eraser.type, eraser.size)} shape={eraser.shape} />
                    </div>
                )}
                {canDraw && editing && (
                    <WhiteboardTextEditor key={editing.id} board={board} text={editing.text} view={view} size={size} dark={dark} />
                )}
            </div>
            {loaded && (
                <div role="group" aria-label="View" className="absolute bottom-2 right-2 flex items-center rounded-full bg-[#1f1f1f] p-0.5 shadow-md ring-1 ring-white/20">
                    <button type="button" onClick={() => zoomBy(-1)} disabled={view.zoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out" className={ZOOM_BUTTON_CLASS}>
                        <Minus className="w-4 h-4" />
                    </button>
                    <button
                        type="button"
                        onClick={() => board.setView(zoomTo(view, size, 1))}
                        aria-label={`Zoom is ${Math.round(view.zoom * 100)}%. Reset to 100%`}
                        title="Reset to 100%"
                        className={`${ZOOM_BUTTON_CLASS} w-12 text-xs! tabular-nums`}
                    >
                        {Math.round(view.zoom * 100)}%
                    </button>
                    <button type="button" onClick={() => zoomBy(1)} disabled={view.zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in" className={ZOOM_BUTTON_CLASS}>
                        <Plus className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={handleFit} aria-label="Fit to screen" title="Fit to screen" className={ZOOM_BUTTON_CLASS}>
                        <Maximize className="w-4 h-4" />
                    </button>
                    <button
                        type="button"
                        onClick={() => board.setBackground({ pattern: showGrid ? "none" : "grid" })}
                        disabled={!canDraw}
                        aria-label="Grid"
                        aria-pressed={showGrid}
                        title={showGrid ? "Hide the grid for everyone" : "Show a grid for everyone"}
                        className={showGrid ? `${VIEW_BUTTON_CLASS} bg-[#a8c7fa] text-[#062e6f]` : ZOOM_BUTTON_CLASS}
                    >
                        <Grid3x3 className="w-4 h-4" />
                    </button>
                    <WhiteboardBackgroundPicker
                        key={canDraw} // closes it when drawing is turned off
                        background={background}
                        pattern={pattern}
                        disabled={!canDraw}
                        onChange={board.setBackground}
                        buttonClass={ZOOM_BUTTON_CLASS}
                    />
                </div>
            )}
        </div>
    );
}
