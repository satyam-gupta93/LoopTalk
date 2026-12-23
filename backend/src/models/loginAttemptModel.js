import mongoose, { Schema } from "mongoose";

// Tracks failed sign-in attempts within a 15-minute sliding window (Task 2.2).
// Keyed by normalized identifier (so non-existent accounts behave identically
// to existing ones) and by userId when the account exists.
const loginAttemptSchema = new Schema({
    key: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    attempts: { type: [Date], default: [] },
    lockedUntil: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
}, { timestamps: true });

loginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const LoginAttempt = mongoose.model("LoginAttempt", loginAttemptSchema);

export { LoginAttempt };
