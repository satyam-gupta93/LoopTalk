import { votePercent } from "./polls";

// Task 20.4 — An .xlsx file opens in Excel already laid out: wide results column, wrapped text and tall rows.
// A CSV cannot carry any of that, which is why the download is a workbook instead.
const COLUMNS = [
    { header: "Poll", width: 8 },
    { header: "Question", width: 28 },
    { header: "Type", width: 16 },
    { header: "Anonymous", width: 12 },
    { header: "Started", width: 22 },
    { header: "Ended", width: 22 },
    { header: "Total voters", width: 14 },
    { header: "Voting results", width: 52 },
];

const pad = (number) => String(number).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formatDate = (value) => {
    if (!value) return "";
    const date = new Date(value);
    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// One line per option. Each voter of a non-anonymous poll gets their own line under it.
const resultsLines = (poll) => {
    const { counts, voterCount, voters } = poll.results;
    return poll.options.flatMap(({ id, text }) => {
        const count = counts[id] || 0;
        const line = `${text} → ${plural(count, "vote")}${count > 0 ? ` (${votePercent(count, voterCount)}%)` : ""}`;
        const names = poll.anonymous ? [] : (voters?.[id] || []).map((name) => `    ${name}`);
        return [line, ...names];
    });
};

const escapeXml = (value) =>
    String(value ?? "").replace(/[<>&'"]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[char]);

const columnLetter = (index) => String.fromCharCode(65 + index);

const cellXml = (row, col, value, style) => {
    const ref = `${columnLetter(col)}${row}`;
    if (typeof value === "number") return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
};

const sheetXml = (polls) => {
    const header = COLUMNS.map((column, col) => cellXml(1, col, column.header, 1)).join("");
    const rows = polls.map((poll, index) => {
        const row = index + 2;
        const lines = resultsLines(poll);
        const values = [
            index + 1,
            poll.question,
            poll.type === "multiple" ? "Multiple choice" : "Single choice",
            poll.anonymous ? "Yes" : "No",
            formatDate(poll.launchedAt),
            formatDate(poll.endedAt),
            poll.results.voterCount,
            lines.join("\n"),
        ];
        // About 15 points per line, plus a little padding, so every option is visible without resizing.
        const height = Math.max(22, lines.length * 16 + 8);
        const resultsCol = values.length - 1;
        return `<row r="${row}" ht="${height}" customHeight="1">${values.map((value, col) => cellXml(row, col, value, col === resultsCol || col === 1 ? 2 : 3)).join("")}</row>`;
    });
    const cols = COLUMNS.map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols>
<sheetData><row r="1" ht="22" customHeight="1">${header}</row>${rows.join("")}</sheetData>
</worksheet>`;
};

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="4">
<xf/>
<xf fontId="1" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf applyAlignment="1"><alignment vertical="top"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
        let c = i;
        for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[i] = c >>> 0;
    }
    return table;
})();

const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
};

const u16 = (value) => [value & 0xff, (value >>> 8) & 0xff];
const u32 = (value) => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];

// Uncompressed ZIP, which is all an .xlsx needs.
const zip = (files) => {
    const encoder = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const [name, text] of files) {
        const nameBytes = encoder.encode(name);
        const data = encoder.encode(text);
        const crc = crc32(data);
        // Excel rejects a ZIP whose date is zero, so every entry is stamped 1 Jan 2026.
        const dosTime = [0, 0];
        const dosDate = [0x21, 0x5c];
        const local = Uint8Array.from([
            0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0, 0, 0, ...dosTime, ...dosDate,
            ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), 0, 0,
        ]);
        chunks.push(local, nameBytes, data);
        central.push(Uint8Array.from([
            0x50, 0x4b, 0x01, 0x02, 20, 0, 20, 0, 0, 0, 0, 0, ...dosTime, ...dosDate,
            ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length),
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(offset),
        ]), nameBytes);
        offset += local.length + nameBytes.length + data.length;
    }
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = Uint8Array.from([
        0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length),
        ...u32(centralSize), ...u32(offset), 0, 0,
    ]);
    return new Blob([...chunks, ...central, end], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
};

export const pollsToXlsx = (polls) =>
    zip([
        ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`],
        ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`],
        ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Polls" sheetId="1" r:id="rId1"/></sheets>
</workbook>`],
        ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`],
        ["xl/styles.xml", STYLES],
        ["xl/worksheets/sheet1.xml", sheetXml(polls)],
    ]);

export const downloadPollsExcel = async (code, polls) => {
    const url = URL.createObjectURL(pollsToXlsx(polls));
    const link = document.createElement("a");
    link.href = url;
    link.download = `looptalk-polls-${code}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};
