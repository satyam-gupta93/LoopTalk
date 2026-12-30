import mongoose, { Schema } from "mongoose";

// Task 24.3 — The whiteboard as it was when a meeting ended. Like the notes, a restarted meeting gets another one each
// time it ends.
const sessionWhiteboardSchema = new Schema({
  meeting: { type: Schema.Types.ObjectId, ref: "Meeting", required: true },
  // [{ type, color, width, points: [[x, y], ...] }], oldest first. Notes and text boxes also have their text, and text
  // boxes how it looks. Connectors have no points but the ids of the two things they join, and only those things have an
  // id. Pen lines say which `pen` they were drawn with, unless they are from before there were several, and a fountain
  // pen's how wide they are at each point. Partly erased ones have `gaps`, the parts that are gone. Pen lines saved before Task 24.6 have no type. The strokes were checked when
  // they were drawn, and Mixed saves Mongoose from checking up to 200,000 points again.
  strokes: { type: Schema.Types.Mixed, required: true },
  // A colour, and "none", "grid", "dots" or "lines". Boards from before these could be changed are plain white.
  background: { type: String },
  pattern: { type: String },
  endedAt: { type: Date, required: true },
});

sessionWhiteboardSchema.index({ meeting: 1, endedAt: -1 });

const SessionWhiteboard = mongoose.model("SessionWhiteboard", sessionWhiteboardSchema);

export { SessionWhiteboard };
