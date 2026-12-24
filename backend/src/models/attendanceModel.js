import mongoose, { Schema } from "mongoose";

const visitSchema = new Schema(
  {
    joinedAt: { type: Date, required: true },
    leftAt: { type: Date, default: null },
    durationSec: { type: Number, default: 0 },
    leaveReason: {
      type: String,
      enum: ["left", "removed", "meeting ended", "connection lost", null],
      default: null,
    },
  },
  { _id: false }
);

const attendanceSchema = new Schema(
  {
    meetingId: {
      type: Schema.Types.ObjectId,
      ref: "Meeting",
      required: true,
      index: true,
    },
    meetingCode: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    // Unique per person within a meeting: "user:<id>" or "guest:<normalizedName>".
    participantKey: {
      type: String,
      required: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ["host", "cohost", "participant", "guest"],
      default: "participant",
    },
    visits: {
      type: [visitSchema],
      default: [],
    },
    totalDurationSec: {
      type: Number,
      default: 0,
    },
    // Used by Task 5.8 ("Remove from my history") without affecting other participants.
    hiddenByUser: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

attendanceSchema.index({ meetingId: 1, participantKey: 1 }, { unique: true });

const Attendance = mongoose.model("Attendance", attendanceSchema);

export { Attendance };
