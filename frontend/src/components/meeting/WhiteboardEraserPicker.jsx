import React from "react";
import { Check, Circle, Crosshair, Eraser, Lasso, RectangleHorizontal, Spline, Square } from "lucide-react";
import usePopup from "../../hooks/usePopup";
import { BLACK_INK, inkOn, isDark } from "../../utils/whiteboardBackground";
import { ERASERS, eraserBox, eraserInfo } from "../../utils/whiteboardEraser";
import WhiteboardEraserShape from "./WhiteboardEraserShape";

const ICONS = {
    standard: Eraser,
    block: RectangleHorizontal,
    precision: Crosshair,
    stroke: Spline,
    lasso: Lasso,
};
const ABOUT = {
    standard: "Erases the part of a pen line it touches.",
    block: "Erases pen lines in larger areas.",
    precision: "Erases small parts of pen lines. Zoom in for more detail.",
    stroke: "Removes anything it touches completely.",
    lasso: "Draw around things to remove everything inside or touching the loop.",
};
const ONLY_PEN = "Shapes, notes and text stay. Use Stroke or Lasso for those.";
const SHAPES = [
    { shape: "circle", label: "Circle", icon: <Circle className="w-3.5 h-3.5" /> },
    { shape: "rectangle", label: "Square", icon: <Square className="w-3.5 h-3.5" /> },
];

const PREVIEW_GAP_PX = 8;

// The eraser in the toolbar. It opens the kinds of eraser, and shows the chosen one. Every kind keeps its own size and shape.
export default function WhiteboardEraserPicker({ tool, eraser, background, onPick, onSize, onShape, buttonClass }) {
    const { open, setOpen, ref } = usePopup();
    const { type, size, shape } = eraser;
    const { label, cuts, shapes, min, max } = eraserInfo(type);
    const Icon = ICONS[type];
    // High enough for the largest size, so it doesn't change while choosing one.
    const previewHeight = shapes.length > 0 ? eraserBox(type, max)[1] + PREVIEW_GAP_PX : 0;

    const handleClick = () => {
        if (tool !== "eraser") onPick(type);
        setOpen(tool !== "eraser" || !open);
    };

    return (
        // On a narrow board the popup hangs from the whole toolbar instead, because it wouldn't fit beside the button.
        <div ref={ref} className="@xl:relative">
            <button
                type="button"
                onClick={handleClick}
                aria-label={`Eraser, ${label.toLowerCase()} chosen`}
                aria-expanded={open}
                aria-pressed={tool === "eraser"}
                title={`Eraser: ${label}`}
                className={buttonClass(tool === "eraser")}
            >
                <Icon className="w-4 h-4" />
            </button>
            {open && (
                <div className="absolute top-full left-0 @xl:left-auto @xl:right-0 z-20 mt-2 w-64 p-2 rounded-2xl bg-[#1f1f1f] border border-[#444746] shadow-2xl">
                    <div role="group" aria-label="Eraser type" className="grid grid-cols-2 gap-1">
                        {ERASERS.map(({ type: other, label: name }) => {
                            const EraserIcon = ICONS[other];
                            const isChosen = other === type;
                            return (
                                <button
                                    key={other}
                                    type="button"
                                    onClick={() => onPick(other)}
                                    aria-pressed={isChosen}
                                    className={`h-8 px-2.5 flex items-center gap-2 rounded-full text-xs! transition cursor-pointer ${isChosen ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#e3e3e3] hover:bg-[#333537]"}`}
                                >
                                    <EraserIcon className="w-4 h-4 shrink-0" />
                                    {name}
                                    {isChosen && <Check className="w-3.5 h-3.5 ml-auto shrink-0" />}
                                </button>
                            );
                        })}
                    </div>
                    <p className="mt-2 px-1 pt-2 border-t border-[#444746] text-[11px] leading-snug text-[#c4c7c5]">
                        {ABOUT[type]} {cuts && ONLY_PEN}
                    </p>
                    {shapes.length > 0 && (
                        <>
                            <div className="relative mt-2 rounded-lg overflow-hidden ring-1 ring-white/20 [@media(max-height:700px)]:hidden" style={{ height: previewHeight, backgroundColor: background }} aria-hidden="true">
                                <svg viewBox="0 -14 240 28" className="w-full h-full">
                                    <path d="M16 0C60 -14 90 -14 120 0S180 14 224 0" fill="none" stroke={inkOn(BLACK_INK, isDark(background))} strokeWidth="5" strokeLinecap="round" />
                                </svg>
                                <div className="absolute top-1/2 left-1/2">
                                    <WhiteboardEraserShape box={eraserBox(type, size)} shape={shape} />
                                </div>
                            </div>
                            <div className="mt-2 px-1 h-7 flex items-center gap-2 text-xs text-[#e3e3e3]">
                                <label className="flex-1 min-w-0 flex items-center gap-2">
                                    Size
                                    <input
                                        type="range"
                                        min={min}
                                        max={max}
                                        value={size}
                                        onChange={(e) => onSize(Number(e.target.value))}
                                        className="flex-1 min-w-0 accent-[#a8c7fa] cursor-pointer"
                                    />
                                    <span className="w-9 text-right tabular-nums text-[#c4c7c5]">{size}px</span>
                                </label>
                                {shapes.length > 1 && (
                                    <div role="group" aria-label="Eraser shape" className="flex p-0.5 rounded-full bg-[#131314]">
                                        {SHAPES.map(({ shape: other, label: name, icon }) => (
                                            <button
                                                key={other}
                                                type="button"
                                                onClick={() => onShape(other)}
                                                aria-label={name}
                                                aria-pressed={shape === other}
                                                title={name}
                                                className={`w-7 h-6 flex items-center justify-center rounded-full transition cursor-pointer ${shape === other ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#e3e3e3] hover:bg-[#333537]"}`}
                                            >
                                                {icon}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
