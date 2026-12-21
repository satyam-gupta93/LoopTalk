import mongoose, { Schema } from "mongoose";

// One document per signed-in device. Only a hash of the session token is
// stored, so a database leak can't be replayed as a live session.
const sessionSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    // The token replaced by the latest rotation, accepted briefly so tabs
    // renewing at the same moment don't look like a stolen session.
    previousTokenHash: { type: String, default: null, index: true },
    rotatedAt: { type: Date, default: null },
    rememberMe: { type: Boolean, default: true },
    expiresAt: { type: Date, required: true },
    lastActiveAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
}, { timestamps: true });

// MongoDB removes sessions automatically once they expire.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Session = mongoose.model("Session", sessionSchema);

// Every session token that has been rotated out. Seeing one again means a
// copy of the cookie is being replayed, so all of the user's sessions end.
const retiredSessionTokenSchema = new Schema({
    tokenHash: { type: String, required: true, unique: true },
    sessionId: { type: Schema.Types.ObjectId, ref: "Session", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Kept as long as the old cookie could still exist in a browser.
    expiresAt: { type: Date, required: true },
}, { timestamps: true });

retiredSessionTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RetiredSessionToken = mongoose.model("RetiredSessionToken", retiredSessionTokenSchema);

export { Session, RetiredSessionToken };
