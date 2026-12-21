import httpStatus from "http-status";
import { Session } from "../models/sessionModel.js";
import { User } from "../models/userModel.js";
import { verifyAccessToken } from "../utils/session.js";

const unauthorized = (res, code, message) =>
    res.status(httpStatus.UNAUTHORIZED).json({ success: false, code, message });

// Requires a valid access token whose session is still active, so a
// session that was signed out stops working immediately.
export const requireAuth = async (req, res, next) => {
    const header = req.get("authorization") || "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) {
        return unauthorized(res, "UNAUTHENTICATED", "Please sign in to continue.");
    }

    let payload;
    try {
        payload = verifyAccessToken(token);
    } catch (error) {
        if (error.name === "TokenExpiredError") {
            return unauthorized(res, "TOKEN_EXPIRED", "Your session needs to be renewed.");
        }
        return unauthorized(res, "UNAUTHENTICATED", "Please sign in to continue.");
    }

    try {
        const session = await Session.findOne({
            _id: payload.sid,
            userId: payload.sub,
            revokedAt: null,
            expiresAt: { $gt: new Date() },
        });
        if (!session) {
            return unauthorized(res, "SESSION_ENDED", "Please sign in to continue.");
        }

        const user = await User.findById(payload.sub);
        if (!user) {
            return unauthorized(res, "SESSION_ENDED", "Please sign in to continue.");
        }

        req.user = user;
        req.authSession = session;
        return next();
    } catch (error) {
        console.error("Auth check error:", error);
        return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
            success: false,
            message: "Something went wrong. Please try again shortly.",
        });
    }
};
