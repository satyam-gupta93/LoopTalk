import { downloadFile } from "./downloadFile";

const twoDigits = (number) => String(number).padStart(2, "0");

// In the file name, so downloads from a meeting's different sessions don't look the same.
const fileTime = (date) =>
    `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}-${twoDigits(date.getHours())}${twoDigits(date.getMinutes())}`;

// Task 23.3 — The agenda first, with done items ticked, then the notes exactly as they were written.
export const notesToMarkdown = ({ title, code, endedAt, agenda, text }) => {
    const ended = new Date(endedAt).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
    const parts = [`# ${title}`, `Meeting ${code}, ended ${ended}`];
    if (agenda.length > 0) {
        const items = agenda.map(
            (item) => `- [${item.done ? "x" : " "}] ${item.text}${item.minutes ? ` (${item.minutes} min)` : ""}`
        );
        parts.push("## Agenda", items.join("\n"));
    }
    if (text.trim()) parts.push("## Notes", text.trimEnd());
    return `${parts.join("\n\n")}\n`;
};

export const downloadNotes = (meeting, session) => {
    const markdown = notesToMarkdown({ ...session, title: meeting.title, code: meeting.code });
    downloadFile(
        new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
        `looptalk-notes-${meeting.code}-${fileTime(new Date(session.endedAt))}.md`
    );
};
