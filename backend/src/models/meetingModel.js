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
    allowReactions: { type: Boolean, default: true },
    allowQuestions: { type: Boolean, default: true },
    // Task 23.1 — True: everyone can edit the shared notes. False: only host and co-hosts.
    notesEdit: { type: Boolean, default: true },
    // Task 24.1 — True: everyone can draw on the whiteboard. False: only host and co-hosts.
    whiteboardEdit: { type: Boolean, default: true },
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
    // The registered user who created the meeting; regains host on return (Task 7.7).
    creatorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    // Role the current host held before becoming host; they return to it when handing hosting on.
    // Null when the current host is the creator (the creator steps down to co-host).
    hostPreviousRole: {
      type: String,
      enum: ["cohost", "participant", null],
      default: null,
    },
    // Set once the host manually transfers hosting; the creator then no longer retakes it on return (Task 7.7).
    hostManuallyTransferred: { type: Boolean, default: false },
    // Assigned by the host in Feature 7; co-hosts can change settings but not end the meeting.
    coHostIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    // Guests the host made co-host, keyed by guest pass id. Guests can never be host.
    coHostGuestIds: [{ type: String }],
    // Removed users & guests (Task 9.4 — cannot rejoin this meeting unless host allows it again).
    removedUserIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    removedGuestIds: [{ type: String }],
    // Banned users & guests (Task 6.2 / Feature 9).
    bannedUserIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    bannedGuestIds: [{ type: String }],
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
    // Task 21.3 — The question shown above the video. Only counts while that question is still open.
    highlightedQuestionId: { type: Schema.Types.ObjectId, ref: "Question", default: null },
    settings: {
      type: meetingSettingsSchema,
      default: () => ({}),
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },
    // Encrypted copy so host & co-hosts can view the password (Task 10.2); never sent to participants.
    passwordEncrypted: {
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

// Single-host rule: the host never also appears in the co-host list.
meetingSchema.pre("save", function enforceSingleHost(next) {
  if (this.hostId && Array.isArray(this.coHostIds)) {
    const hostId = String(this.hostId);
    const filtered = this.coHostIds.filter((id) => String(id) !== hostId);
    if (filtered.length !== this.coHostIds.length) this.coHostIds = filtered;
  }
  next();
});

const Meeting = mongoose.model("Meeting", meetingSchema);

export { Meeting };
