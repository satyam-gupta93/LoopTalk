// What was erased from a pen line. The line keeps all its points and has `gaps`: the parts that are gone, as [start, end] in
// order, where 2.5 is halfway between its third and fourth point. That stays right when the line is moved or resized, and
// when two people erase from it at once, both just add up (backend/src/utils/whiteboard.js).
export const joinGaps = (gaps) => {
    const joined = [];
    [...gaps].sort((a, b) => a[0] - b[0]).forEach(([start, end]) => {
        const last = joined.at(-1);
        if (last && start <= last[1]) last[1] = Math.max(last[1], end);
        else joined.push([start, end]);
    });
    return joined;
};

// The parts that are in one of these but not in the other.
export const changedGaps = (a, b) => {
    const without = (gaps, taken) =>
        taken.reduce(
            (left, [start, end]) =>
                left.flatMap(([from, to]) => [[from, Math.min(to, start)], [Math.max(from, end), to]].filter(([low, high]) => high > low)),
            gaps
        );
    return [...without(a, b), ...without(b, a)];
};

// The parts that are still there of a line with `count` points.
export const partsLeft = (count, gaps) => {
    const parts = [];
    let from = 0;
    gaps.forEach(([start, end]) => {
        if (start > from) parts.push([from, start]);
        from = Math.max(from, end);
    });
    if (from < count - 1) parts.push([from, count - 1]);
    return parts;
};

export const isAllErased = (count, gaps) => gaps.length > 0 && partsLeft(count, gaps).length === 0;

// Part of a list with a value, or a list of numbers, for every point. The ends are usually between two points.
export const sliceLine = (list, [start, end]) => {
    const at = (position) => {
        const i = Math.min(Math.floor(position), list.length - 2);
        const share = position - i;
        const mix = (a, b) => a + (b - a) * share;
        return Array.isArray(list[i]) ? list[i].map((value, axis) => mix(value, list[i + 1][axis])) : mix(list[i], list[i + 1]);
    };
    return [at(start), ...list.slice(Math.floor(start) + 1, Math.ceil(end)), at(end)];
};
