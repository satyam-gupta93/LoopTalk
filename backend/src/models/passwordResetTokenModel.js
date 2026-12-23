import mongoose, { Schema } from "mongoose";

// Stores hashed password-reset tokens (Tasks 2.5 & 2.6).
// Valid for 30 minutes, usable once, and requesting a new link invalidates
// earlier unused links for the same user.
const passwordResetTokenSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    tokenHash: { type: String, required: true, unique: true },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
}, { timestamps: true });

passwordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const PasswordResetToken = mongoose.model("PasswordResetToken", passwordResetTokenSchema);

export { PasswordResetToken };
