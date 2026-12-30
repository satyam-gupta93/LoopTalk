import React from "react";
import { Circle, MoveUpRight, Shapes, Slash, Square, Triangle } from "lucide-react";
import usePopup from "../../hooks/usePopup";
import { CONNECTORS, SHAPES, isConnector } from "../../utils/whiteboardShapes";

// Lucide's curved arrows look like undo and redo.
const CurvedArrow = ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M4 19C4 11 10 7 20 8" />
        <path d="m15 3 5 5-5 5" />
    </svg>
);
// Task 24.10 — Two objects with a line between them.
const ConnectorIcon = ({ curved, arrow, className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <rect x="2" y="16" width="6" height="6" rx="1" />
        <rect x="16" y="2" width="6" height="6" rx="1" />
        {curved ? <path d="M5 13C5 8 8 5 12.5 5" /> : <path d="m9.5 14.5 5-5" />}
        {arrow && <path d={curved ? "m10 2.5 2.5 2.5L10 7.5" : "M10.5 9.5h4v4"} />}
    </svg>
);
const ICONS = {
    rectangle: Square,
    circle: Circle,
    triangle: Triangle,
    line: Slash,
    arrow: MoveUpRight,
    "curved-arrow": CurvedArrow,
};

// Tasks 24.6 & 24.10 — One toolbar button that opens the shapes and connectors. It shows the chosen one while it is in use.
export default function WhiteboardShapePicker({ tool, connectorLook, onPick, onPickConnector, buttonClass }) {
    const { open, setOpen, ref } = usePopup();
    const chosen = SHAPES.find(({ type }) => type === tool);
    const isChosenConnector = ({ curved, arrow }) =>
        isConnector(tool) && connectorLook.curved === curved && connectorLook.arrow === arrow;
    const connector = CONNECTORS.find(isChosenConnector);
    const Icon = chosen ? ICONS[chosen.type] : Shapes;
    const chosenLabel = (chosen || connector)?.label.toLowerCase();
    const label = `Shapes and connectors${chosenLabel ? `, ${chosenLabel} chosen` : ""}`;

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                aria-label={label}
                aria-expanded={open}
                aria-pressed={Boolean(chosenLabel)}
                title="Shapes and connectors"
                className={buttonClass(Boolean(chosenLabel))}
            >
                {connector ? <ConnectorIcon {...connectorLook} className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
            </button>
            {open && (
                <div className="absolute top-full left-0 z-20 mt-2 p-1.5 rounded-2xl bg-[#1f1f1f] border border-[#444746] shadow-2xl">
                    <div role="group" aria-label="Shapes" className="grid grid-cols-3 justify-items-center gap-1">
                        {SHAPES.map(({ type, label: name }) => {
                            const ShapeIcon = ICONS[type];
                            return (
                                <button
                                    key={type}
                                    type="button"
                                    onClick={() => {
                                        onPick(type);
                                        setOpen(false);
                                    }}
                                    aria-label={name}
                                    aria-pressed={tool === type}
                                    title={name}
                                    className={buttonClass(tool === type)}
                                >
                                    <ShapeIcon className="w-4 h-4" />
                                </button>
                            );
                        })}
                    </div>
                    <div role="group" aria-label="Connectors" className="mt-1.5 pt-1.5 grid grid-cols-[repeat(4,2rem)] gap-1 border-t border-[#444746]">
                        {CONNECTORS.map(({ label: name, ...look }) => (
                            <button
                                key={name}
                                type="button"
                                onClick={() => {
                                    onPickConnector(look);
                                    setOpen(false);
                                }}
                                aria-label={name}
                                aria-pressed={isChosenConnector(look)}
                                title={name}
                                className={buttonClass(isChosenConnector(look))}
                            >
                                <ConnectorIcon {...look} className="w-4 h-4" />
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
