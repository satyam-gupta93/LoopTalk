// Task 21.4 — The server never sends the author's name for an anonymous question.
export const askerName = ({ anonymous, name }) => (anonymous ? "Anonymous" : name || "Someone");
