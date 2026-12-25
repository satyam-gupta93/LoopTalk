import mongoose, { Schema } from "mongoose";

// Task 9.10 — Audit trail of every host/co-host action: who did it, what, to whom, and when.
const hostActionLogSchema = new Schema(
  {
    meetingCode: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    action: { type: String, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorGuestId: { type: String, default: null },
    actorName: { type: String, default: null },
    actorRole: { type: String, default: null },
    targetUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    targetGuestId: { type: String, default: null },
    targetName: { type: String, default: null },
    details: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

hostActionLogSchema.index({ meetingCode: 1, createdAt: -1 });

const HostActionLog = mongoose.model("HostActionLog", hostActionLogSchema);

export { HostActionLog };
