import mongoose, { Schema } from "mongoose";

// Holds a provider sign-in that needs an email entered and verified before an
// account is linked or created (Task 3.6). Auto-expires after 30 minutes.
const pendingOAuthSchema = new Schema({
    tokenHash: { type: String, required: true, unique: true },
    provider: { type: String, required: true },
    googleId: { type: String, required: true },
    name: { type: String, default: "" },
    picture: { type: String, default: "" },
    suggestedEmail: { type: String, default: null },
    next: { type: String, default: "/home" },
    email: { type: String, default: null, lowercase: true, trim: true },
    verifyTokenHash: { type: String, default: null, index: true },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
}, { timestamps: true });

pendingOAuthSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const PendingOAuth = mongoose.model("PendingOAuth", pendingOAuthSchema);

export { PendingOAuth };
