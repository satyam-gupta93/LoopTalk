import mongoose, { Schema } from "mongoose";

const agendaItemSchema = new Schema(
  {
    text: { type: String, required: true },
    minutes: { type: Number, default: null },
    done: { type: Boolean, default: false },
  },
  { _id: false }
);

// Task 23.3 — The notes and agenda as they were when a meeting ended. A restarted meeting is the same Meeting
// record, so each time it ends it gets another one of these and the earlier ones stay as they are.
const sessionNotesSchema = new Schema({
  meeting: { type: Schema.Types.ObjectId, ref: "Meeting", required: true },
  text: { type: String, default: "" },
  agenda: { type: [agendaItemSchema], default: [] },
  endedAt: { type: Date, required: true },
});

sessionNotesSchema.index({ meeting: 1, endedAt: -1 });

const SessionNotes = mongoose.model("SessionNotes", sessionNotesSchema);

export { SessionNotes };
