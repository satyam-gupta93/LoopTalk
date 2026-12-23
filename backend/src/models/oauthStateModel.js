import mongoose, { Schema } from "mongoose";

// One record per provider sign-in attempt (Task 3.1). The state value sent to
// the provider is stored hashed, works once, and expires after 10 minutes.
const oauthStateSchema = new Schema({
    stateHash: { type: String, required: true, unique: true },
    provider: { type: String, required: true },
    mode: { type: String, enum: ["signin", "link"], default: "signin" },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    next: { type: String, default: "/home" },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
}, { timestamps: true });

oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const OAuthState = mongoose.model("OAuthState", oauthStateSchema);

export { OAuthState };
