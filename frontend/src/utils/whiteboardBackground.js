// The whiteboard's background, which everyone shares: a colour, and a pattern on top of it (drawn in whiteboardDraw.js).
// And what has to look different on a dark one. The defaults and patterns are also in backend/src/utils/whiteboard.js.
export const DEFAULT_BACKGROUND = "#ffffff";
export const DEFAULT_PATTERN = "none";
export const BACKGROUNDS = [
    { value: DEFAULT_BACKGROUND, label: "White" },
    { value: "#202124", label: "Dark" },
    { value: "#e8eaed", label: "Light Grey" },
    { value: "#fdf6e3", label: "Cream" },
    { value: "#e3eefd", label: "Light Blue" },
    { value: "#e4f4e8", label: "Light Green" },
];
export const PATTERNS = [
    { type: DEFAULT_PATTERN, label: "None" },
    { type: "grid", label: "Grid" },
    { type: "dots", label: "Dots" },
    { type: "lines", label: "Lines" },
];

const toRgb = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
const toHex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

// Whether light lines are easier to see on this colour than black ones.
const DARK_BELOW = 0.19;
export const isDark = (hex) => {
    const [red, green, blue] = toRgb(hex).map((value) => {
        const share = value / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue < DARK_BELOW;
};

// Black ink couldn't be seen on a dark background, so there it is shown as white. What is saved stays black, so it is
// right again when the background changes.
export const BLACK_INK = "#1f1f1f";
const BLACK_INK_ON_DARK = "#f1f3f4";
export const inkOn = (color, dark) => (dark && color === BLACK_INK ? BLACK_INK_ON_DARK : color);

// The lines of a pattern: the background with a `share` of dark or light in it.
const DARK_LINE = [25, 45, 75];
const LIGHT_LINE = [255, 255, 255];
export const lineOn = (background, share) => {
    const line = isDark(background) ? LIGHT_LINE : DARK_LINE;
    return toHex(toRgb(background).map((value, i) => value + (line[i] - value) * share));
};

export const COLOR_FORMATS = [
    { type: "hex", label: "HEX", example: "#1f2a44" },
    { type: "rgb", label: "RGB", example: "rgb(31, 42, 68)" },
    { type: "hsl", label: "HSL", example: "hsl(222, 37%, 19%)" },
];
const toHsl = (hex) => {
    const [red, green, blue] = toRgb(hex).map((value) => value / 255);
    const most = Math.max(red, green, blue);
    const range = most - Math.min(red, green, blue);
    const lightness = most - range / 2;
    if (range === 0) return [0, 0, lightness * 100];
    let hue = 4 + (red - green) / range;
    if (most === red) hue = (green - blue) / range;
    else if (most === green) hue = 2 + (blue - red) / range;
    return [(hue * 60 + 360) % 360, (range / (1 - Math.abs(2 * lightness - 1))) * 100, lightness * 100];
};
const fromHsl = (hue, saturation, lightness) => {
    const [s, l] = [saturation / 100, lightness / 100];
    const reach = s * Math.min(l, 1 - l);
    return toHex([0, 8, 4].map((offset) => {
        const k = (offset + hue / 30) % 12;
        return (l - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
    }));
};
export const formatColor = (hex, format) => {
    if (format === "hex") return hex;
    if (format === "rgb") return `rgb(${toRgb(hex).join(", ")})`;
    const [hue, saturation, lightness] = toHsl(hex).map(Math.round);
    return `hsl(${hue % 360}, ${saturation}%, ${lightness}%)`;
};

// What someone typed as #rrggbb, or null when it isn't a colour. The brackets, commas and signs may be left out; `format`
// says what bare numbers are.
export const readColor = (text, format) => {
    const typed = text.trim().toLowerCase();
    if (format === "hex" || typed.startsWith("#")) {
        const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(typed)?.[1];
        if (digits) return `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
    }
    const [, named, inside] = /^(rgb|hsl)a?\((.*)\)$/.exec(typed) || [];
    const kind = named || format;
    const parts = (inside ?? typed).split(/[\s,]+/).filter(Boolean);
    if (kind === "hex" || parts.length !== 3) return null;
    const numbers = parts.map(parseFloat);
    const areNumbers = (...shapes) => parts.every((part, i) => shapes[i].test(part));
    if (kind === "rgb") {
        const channel = /^\d+(\.\d+)?$/;
        return areNumbers(channel, channel, channel) && numbers.every((value) => value <= 255) ? toHex(numbers) : null;
    }
    const percent = /^\d+(\.\d+)?%?$/;
    if (!areNumbers(/^-?\d+(\.\d+)?(deg|°)?$/, percent, percent) || numbers[1] > 100 || numbers[2] > 100) return null;
    return fromHsl(((numbers[0] % 360) + 360) % 360, numbers[1], numbers[2]);
};
