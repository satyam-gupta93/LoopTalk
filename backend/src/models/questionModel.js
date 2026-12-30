import mongoose, { Schema } from "mongoose";

export const MAX_QUESTION_LENGTH = 300;

// One entry per person, keyed by their real meeting identity.
const upvoteSchema = new Schema(
  {
    participantKey: { type: String, required: true },
    name: { type: String, default: null },
  },
  { _id: false }
);

// Task 21.1 — A question someone asked during a meeting.
const questionSchema = new Schema(
  {
    meeting: { type: Schema.Types.ObjectId, ref: "Meeting", required: true },
    text: { type: String, required: true, trim: true, maxlength: MAX_QUESTION_LENGTH },
    // The author's real meeting identity ("user:<id>" or "guest:<id>"). Never sent to clients.
    participantKey: { type: String, required: true },
    // Name when asking, so it survives the author leaving. Never saved for an anonymous question (Task 21.4).
    name: { type: String, default: null },
    anonymous: { type: Boolean, default: false },
    upvotes: { type: [upvoteSchema], default: [] },
    status: { type: String, enum: ["open", "answered", "dismissed"], default: "open" },
    // Set when an ended meeting is restarted, so its earlier questions stay out of the new session.
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

questionSchema.index({ meeting: 1, createdAt: -1 });

const Question = mongoose.model("Question", questionSchema);

export { Question };
