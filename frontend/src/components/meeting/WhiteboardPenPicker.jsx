import React, { useEffect, useRef } from "react";
import { Feather, Highlighter, Pencil, PenTool } from "lucide-react";
import usePopup from "../../hooks/usePopup";
import { isDark } from "../../utils/whiteboardBackground";
import { drawStroke } from "../../utils/whiteboardDraw";
import { PENS, penInfo } from "../../utils/whiteboardPens";

const SVG_PROPS = {
    viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
};
const BallpointIcon = ({ className }) => (
    <svg {...SVG_PROPS} className={className}>
        <g transform="rotate(45 12 12)">
            <path d="M9 6h6v11l-3 5-3-5z" />
            <path d="M12 6V2M9 13h6" />
        </g>
    </svg>
);
const MarkerIcon = ({ className }) => (
    <svg {...SVG_PROPS} className={className}>
        <path d="M7 12h10v9H7z" />
        <path d="M9 12V7l6-4v9" />
    </svg>
);
const CrayonIcon = ({ className }) => (
    <svg {...SVG_PROPS} className={className}>
        <path d="M8 9h8v12H8z" />
        <path d="m9 9 2-6h2l2 6" />
        <path d="M8 13h8M8 17h8" />
    </svg>
);
const ICONS = {
    pencil: Pencil,
    ballpoint: BallpointIcon,
    marker: MarkerIcon,
    highlighter: Highlighter,
    fountain: Feather,
    crayon: CrayonIcon,
    fineliner: PenTool,
};

// A wave, drawn slower in the middle.
const SAMPLE_WIDTH = 232;
const SAMPLE_HEIGHT = 48;
const SAMPLE_STEPS = Array.from({ length: 41 }, (_, i) => i / 40);
const SAMPLE_POINTS = SAMPLE_STEPS.map((t) => [26 + t * (SAMPLE_WIDTH - 52), SAMPLE_HEIGHT / 2 - Math.sin(t * Math.PI * 2) * 8]);
const SAMPLE_WIDTHS = SAMPLE_STEPS.map((t) => 0.3 + 0.7 * Math.sin(t * Math.PI));

// What the pen draws at 100% zoom.
function PenSample({ pen, color, width, background }) {
    const canvasRef = useRef(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.round(SAMPLE_WIDTH * ratio);
        canvas.height = Math.round(SAMPLE_HEIGHT * ratio);
        const ctx = canvas.getContext("2d");
        ctx.scale(ratio, ratio);
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
        const widths = pen === "fountain" ? { widths: SAMPLE_WIDTHS } : {};
        drawStroke(ctx, { type: "pen", pen, color, width, points: SAMPLE_POINTS, ...widths }, 0, isDark(background));
    }, [pen, color, width, background]);
    return <canvas ref={canvasRef} aria-hidden="true" className="block rounded-lg ring-1 ring-white/20" style={{ width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT }} />;
}

// The pen in the toolbar. It opens the kinds of pen, and shows the chosen one. Every kind has its own thickness.
export default function WhiteboardPenPicker({ tool, pen, width, color, background, onPick, onWidth, buttonClass }) {
    const { open, setOpen, ref } = usePopup();
    const { label, min, max } = penInfo(pen);
    const Icon = ICONS[pen];

    const handleClick = () => {
        if (tool !== "pen") onPick(pen);
        setOpen(tool !== "pen" || !open);
    };

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                onClick={handleClick}
                aria-label={`Pen, ${label.toLowerCase()} chosen`}
                aria-expanded={open}
                aria-pressed={tool === "pen"}
                title={`Pen: ${label}`}
                className={buttonClass(tool === "pen")}
            >
                <Icon className="w-4 h-4" />
            </button>
            {open && (
                <div className="absolute top-full left-0 z-20 mt-2 w-max p-2 rounded-2xl bg-[#1f1f1f] border border-[#444746] shadow-2xl">
                    <div role="group" aria-label="Pen type" className="grid grid-cols-2 gap-1">
                        {PENS.map(({ type, label: name }) => {
                            const PenIcon = ICONS[type];
                            return (
                                <button
                                    key={type}
                                    type="button"
                                    onClick={() => onPick(type)}
                                    aria-pressed={pen === type}
                                    className={`h-8 px-2.5 flex items-center gap-2 rounded-full text-xs! transition cursor-pointer ${pen === type ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#e3e3e3] hover:bg-[#333537]"}`}
                                >
                                    <PenIcon className="w-4 h-4 shrink-0" />
                                    {name}
                                </button>
                            );
                        })}
                    </div>
                    <div className="mt-2 pt-2 border-t border-[#444746]">
                        <PenSample pen={pen} color={color} width={width} background={background} />
                        <label className="mt-2 px-1 flex items-center gap-2 text-xs text-[#e3e3e3]">
                            Thickness
                            <input
                                type="range"
                                min={min}
                                max={max}
                                step={0.5}
                                value={width}
                                onChange={(e) => onWidth(Number(e.target.value))}
                                className="flex-1 min-w-0 accent-[#a8c7fa] cursor-pointer"
                            />
                            <span className="w-7 text-right tabular-nums text-[#c4c7c5]">{width}</span>
                        </label>
                    </div>
                </div>
            )}
        </div>
    );
}
