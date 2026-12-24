import mongoose, { Schema } from "mongoose";

const meetingSettingsSchema = new Schema(
  {
    waitingRoom: { type: Boolean, default: false },
    allowGuests: { type: Boolean, default: true },
    muteOnEntry: { type: Boolean, default: false },
    cameraOffOnEntry: { type: Boolean, default: false },
    allowChat: { type: Boolean, default: true },
    allowScreenShare: { type: Boolean, default: true },
    allowSelfUnmute: { type: Boolean, default: true },
    allowSelfRename: { type: Boolean, default: true },
    isLocked: { type: Boolean, default: false },
  },
  { _id: false }
);

const meetingSchema = new Schema(
  {
    // Server-issued unique meeting code (e.g. "abc-defg-hij").
    // Sparse so legacy history rows without `code` do not collide.
    code: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    hostId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      index: true,
    },
    // Assigned by the host in Feature 7; co-hosts can change settings but not end the meeting.
    coHostIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    // Users who hid this meeting from their own history (Task 5.8).
    hiddenByUserIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    title: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    status: {
      type: String,
      enum: ["created", "live", "ended"],
      default: "created",
    },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    emptySince: { type: Date, default: null },
    settings: {
      type: meetingSettingsSchema,
      default: () => ({}),
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },

    // Legacy fields kept until Task 5.8 replaces activity history.
    user_id: { type: String },
    meetingCode: { type: String },
    date: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const Meeting = mongoose.model("Meeting", meetingSchema);

export { Meeting };
