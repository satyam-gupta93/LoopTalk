import React, { useEffect, useRef, useState } from "react";
import { Palette, RotateCcw } from "lucide-react";
import usePopup from "../../hooks/usePopup";
import { BACKGROUNDS, COLOR_FORMATS, DEFAULT_BACKGROUND, DEFAULT_PATTERN, PATTERNS, formatColor, readColor } from "../../utils/whiteboardBackground";
import { drawPattern } from "../../utils/whiteboardDraw";

// Sizes of text in buttons and inputs need the "!": Mantine's styles give all of those the size of the page's text.
const TITLE_CLASS = "text-[11px] text-[#c4c7c5]";
const tileClass = (active) =>
    `p-0.5 pb-1 rounded-lg border-2 transition cursor-pointer ${active ? "border-[#a8c7fa]" : "border-transparent hover:border-[#444746]"}`;
const PREVIEW_CLASS = "block w-full h-6 rounded-md border border-white/20";
const NAME_CLASS = "block mt-0.5 text-[11px] leading-3.5 text-[#e3e3e3] whitespace-nowrap";

const PREVIEW_ZOOM = 0.4;
function PatternPreview({ pattern, background }) {
    const canvasRef = useRef(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        const ratio = window.devicePixelRatio || 1;
        const [width, height] = [canvas.clientWidth, canvas.clientHeight];
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const area = { left: 20, top: 30, right: 20 + width / PREVIEW_ZOOM, bottom: 30 + height / PREVIEW_ZOOM };
        drawPattern(ctx, area, PREVIEW_ZOOM, ratio, pattern, background);
    }, [pattern, background]);
    return <canvas ref={canvasRef} aria-hidden="true" className={PREVIEW_CLASS} />;
}

// Any other colour, typed or from the browser's own chooser. Nothing changes for the others until it is applied.
function CustomBackground({ startText, format, onFormat, onApply }) {
    const [text, setText] = useState(startText);
    const [invalid, setInvalid] = useState(false);
    const color = readColor(text, format);
    const { label, example } = COLOR_FORMATS.find(({ type }) => type === format);

    const change = (next) => {
        setText(next);
        setInvalid(false);
    };
    const handleFormat = (next) => {
        if (color) change(formatColor(color, next));
        onFormat(next);
    };
    const handleSubmit = (e) => {
        e.preventDefault();
        if (color) onApply(color, text);
        else setInvalid(true);
    };

    return (
        <form onSubmit={handleSubmit} noValidate className="mt-2 pb-3 border-b border-[#444746]">
            <div className="flex items-center justify-between">
                <p className={TITLE_CLASS}>Custom colour</p>
                <div role="group" aria-label="Colour format" className="flex p-0.5 rounded-full bg-[#131314]">
                    {COLOR_FORMATS.map(({ type, label: name }) => (
                        <button
                            key={type}
                            type="button"
                            onClick={() => handleFormat(type)}
                            aria-pressed={format === type}
                            className={`px-2 h-5 rounded-full text-[11px]! transition cursor-pointer ${format === type ? "bg-[#a8c7fa] text-[#062e6f]" : "text-[#e3e3e3] hover:bg-[#333537]"}`}
                        >
                            {name}
                        </button>
                    ))}
                </div>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
                <label className="relative shrink-0 w-7 h-7 rounded-md border border-white/20 focus-within:ring-2 focus-within:ring-[#a8c7fa]" style={{ backgroundColor: color || "transparent" }} title="Choose a colour">
                    <input
                        type="color"
                        value={color || DEFAULT_BACKGROUND}
                        onChange={(e) => change(formatColor(e.target.value, format))}
                        aria-label="Choose a colour"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                </label>
                <input
                    type="text"
                    value={text}
                    onChange={(e) => change(e.target.value)}
                    maxLength={40}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={example}
                    aria-label={`${label} colour`}
                    aria-invalid={invalid}
                    // Phones zoom in on inputs with smaller text.
                    className={`flex-1 min-w-0 h-7 px-2 rounded-md bg-[#131314] border text-base! sm:text-xs! text-[#e3e3e3] placeholder:text-[#8e918f] focus:outline-none ${invalid ? "border-[#f28b82]" : "border-[#444746] focus:border-[#a8c7fa]"}`}
                />
                <button type="submit" className="shrink-0 h-7 px-2.5 rounded-full bg-[#a8c7fa] text-[#062e6f] text-xs! font-medium! hover:bg-[#c2d7fb] transition cursor-pointer">
                    Apply
                </button>
            </div>
            {invalid && <p role="alert" className="mt-1 text-[11px] text-[#f28b82]">Not a {label} colour. Try {example}</p>}
        </form>
    );
}

// The background everyone sees: its colour and pattern. Only people who may draw can change it.
export default function WhiteboardBackgroundPicker({ background, pattern, disabled, onChange, buttonClass }) {
    const { open, setOpen, ref } = usePopup();
    const [format, setFormat] = useState("hex");
    const [applied, setApplied] = useState(null); // { color, text } as it was typed, because converting it back rounds

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                disabled={disabled}
                aria-label="Background"
                aria-expanded={open}
                title="Background"
                className={buttonClass}
            >
                <Palette className="w-4 h-4" />
            </button>
            {open && (
                <div role="group" aria-label="Background" className="absolute bottom-full right-0 z-20 mb-3 w-68 p-3 rounded-2xl bg-[#1f1f1f] border border-[#444746] shadow-2xl">
                    <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-medium text-[#e3e3e3]">Background for everyone</p>
                        <button
                            type="button"
                            onClick={() => onChange({ background: DEFAULT_BACKGROUND, pattern: DEFAULT_PATTERN })}
                            disabled={background === DEFAULT_BACKGROUND && pattern === DEFAULT_PATTERN}
                            className="h-6 -mr-1.5 px-1.5 flex items-center gap-1 rounded-full text-[11px]! whitespace-nowrap text-[#a8c7fa] hover:bg-[#333537] disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
                        >
                            <RotateCcw className="w-3 h-3" />
                            Reset to Default
                        </button>
                    </div>
                    <div role="group" aria-label="Background colour" className="-mx-1 grid grid-cols-3 gap-0.5">
                        {BACKGROUNDS.map(({ value, label }) => (
                            <button key={value} type="button" onClick={() => onChange({ background: value })} aria-pressed={background === value} className={tileClass(background === value)}>
                                <span className={PREVIEW_CLASS} style={{ backgroundColor: value }} />
                                <span className={NAME_CLASS}>{label}</span>
                            </button>
                        ))}
                    </div>
                    <CustomBackground
                        key={background}
                        startText={applied?.color === background ? applied.text : formatColor(background, format)}
                        format={format}
                        onFormat={setFormat}
                        onApply={(color, text) => {
                            setApplied({ color, text });
                            onChange({ background: color });
                        }}
                    />
                    <p className={`${TITLE_CLASS} mt-2.5 mb-1`}>Pattern</p>
                    <div role="group" aria-label="Pattern" className="-mx-1 grid grid-cols-4 gap-0.5">
                        {PATTERNS.map(({ type, label }) => (
                            <button key={type} type="button" onClick={() => onChange({ pattern: type })} aria-pressed={pattern === type} className={tileClass(pattern === type)}>
                                <PatternPreview pattern={type} background={background} />
                                <span className={NAME_CLASS}>{label}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
