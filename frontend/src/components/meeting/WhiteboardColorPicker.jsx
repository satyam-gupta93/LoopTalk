import React from "react";
import { Pipette, Plus } from "lucide-react";
import usePopup from "../../hooks/usePopup";
import { MORE_COLORS, PEN_COLORS } from "../../utils/whiteboardClient";

const swatchClass = (active) =>
    `p-0.5 rounded-full border-2 transition cursor-pointer ${active ? "border-[#a8c7fa]" : "border-transparent hover:border-[#444746]"}`;

function Swatches({ label, colors, shownColor, onPick }) {
    return (
        <div role="group" aria-label={label} className="grid grid-cols-6 gap-1">
            {colors.map(({ value, label: name }) => (
                <button
                    key={value}
                    type="button"
                    onClick={() => onPick(value)}
                    aria-label={name}
                    aria-pressed={shownColor === value}
                    title={name}
                    className={swatchClass(shownColor === value)}
                >
                    <span className="block w-5 h-5 rounded-full border border-white/50" style={{ backgroundColor: value }} />
                </button>
            ))}
        </div>
    );
}

// More colours for the whiteboard, and any other colour. The button shows the colour in use when it isn't one of those in
// the toolbar. `penColor` is where choosing a custom colour starts when nothing has a colour now.
export default function WhiteboardColorPicker({ shownColor, penColor, customColors, onPick, onStartCustom, onCustom }) {
    const { open, setOpen, ref } = usePopup();
    const isExtra = Boolean(shownColor) && !PEN_COLORS.some(({ value }) => value === shownColor);
    const extraLabel = MORE_COLORS.find(({ value }) => value === shownColor)?.label.toLowerCase() || shownColor;

    const pick = (color) => {
        onPick(color);
        setOpen(false);
    };

    return (
        <div ref={ref} className="relative flex">
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                aria-label={`More colours${isExtra ? `, ${extraLabel} chosen` : ""}`}
                aria-expanded={open}
                aria-pressed={isExtra}
                title="More colours"
                className={`${swatchClass(isExtra)} @md:p-1`}
            >
                {isExtra ? (
                    <span className="block w-5 h-5 rounded-full border border-white/50" style={{ backgroundColor: shownColor }} />
                ) : (
                    <span className="w-5 h-5 flex items-center justify-center rounded-full border border-white/50 text-[#e3e3e3]">
                        <Plus className="w-3.5 h-3.5" />
                    </span>
                )}
            </button>
            {open && (
                <div className="absolute top-full right-0 z-20 mt-2 w-max p-2 rounded-2xl bg-[#1f1f1f] border border-[#444746] shadow-2xl">
                    <Swatches label="More colours" colors={MORE_COLORS} shownColor={shownColor} onPick={pick} />
                    <div className="mt-2 pt-2 border-t border-[#444746]">
                        {customColors.length > 0 && (
                            <Swatches
                                label="Recent custom colours"
                                colors={customColors.map((value) => ({ value, label: value }))}
                                shownColor={shownColor}
                                onPick={pick}
                            />
                        )}
                        {/* The browser's own colour chooser. Not controlled, because it is open while the colour changes. */}
                        <label className="relative mt-1 h-8 px-2 flex items-center gap-2 rounded-full text-xs text-[#e3e3e3] hover:bg-[#333537] focus-within:bg-[#333537] transition cursor-pointer">
                            <Pipette className="w-4 h-4" />
                            Custom colour
                            <input
                                type="color"
                                defaultValue={shownColor || penColor}
                                onClick={onStartCustom}
                                onChange={(e) => onCustom(e.target.value)}
                                aria-label="Custom colour"
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                            />
                        </label>
                    </div>
                </div>
            )}
        </div>
    );
}
