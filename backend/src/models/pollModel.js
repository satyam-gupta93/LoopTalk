import mongoose, { Schema } from "mongoose";
import { MAX_OPTION_LENGTH, MAX_QUESTION_LENGTH, POLL_TYPES } from "../utils/pollRules.js";

const optionSchema = new Schema({
  text: { type: String, required: true, trim: true, maxlength: MAX_OPTION_LENGTH },
});

// One entry per person. `participantKey` is their real meeting identity ("user:<id>" or "guest:<id>").
const voteSchema = new Schema(
  {
    participantKey: { type: String, required: true },
    // Name at the time of voting, so it survives the voter leaving. Always null for anonymous polls.
    name: { type: String, default: null },
    optionIds: { type: [Schema.Types.ObjectId], default: [] },
    votedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// Task 20.1 — A poll belongs to one meeting and starts as a draft that only host and co-hosts can see.
const pollSchema = new Schema(
  {
    meeting: { type: Schema.Types.ObjectId, ref: "Meeting", required: true },
    question: { type: String, required: true, trim: true, maxlength: MAX_QUESTION_LENGTH },
    options: { type: [optionSchema], required: true },
    type: { type: String, enum: POLL_TYPES, default: "single" },
    anonymous: { type: Boolean, default: false },
    status: { type: String, enum: ["draft", "active", "ended"], default: "draft" },
    launchedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    // Task 20.3 — Once shared, everyone sees the totals (never the names).
    resultsShared: { type: Boolean, default: false },
    votes: { type: [voteSchema], default: [] },
    // Guests can be co-hosts, so the creator is either a user or a guest.
    createdBy: {
      userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
      guestId: { type: String, default: null },
      name: { type: String, default: null },
    },
  },
  { timestamps: true }
);

pollSchema.index({ meeting: 1, createdAt: -1 });
// Task 20.2 — The database itself allows one active poll per meeting, even if two hosts launch at once.
pollSchema.index({ meeting: 1 }, { unique: true, partialFilterExpression: { status: "active" } });

const Poll = mongoose.model("Poll", pollSchema);

export { Poll };
