import { Router } from "express";
import {
  login,
  register,
  refreshSession,
  getMe,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  updateProfile,
  updateMeetingPreferences,
  deleteAccount,
  requestEmailChange,
  updateAvatar,
  removeAvatar,
  resendVerification,
  verifyEmail,
  forgotPassword,
  checkResetToken,
  resetPassword,
  setPassword,
  changePassword,
  logout,
  logoutAll,
  addToHistory,
  getUserHistory
} from "../controllers/userController.js";
import {
  startGoogleSignIn,
  startGoogleLink,
  unlinkGoogle,
  googleCallback,
  sendPendingOAuthEmail,
  verifyPendingOAuthEmail,
} from "../controllers/oauthController.js";
import { requireAuth } from "../middleware/auth.js";

const UserRouter = Router();

// Auth Routes
UserRouter.post("/login", login);
UserRouter.post("/register", register);
UserRouter.post("/refresh", refreshSession);
UserRouter.post("/logout", logout);
UserRouter.post("/logout-all", requireAuth, logoutAll);
UserRouter.get("/me", requireAuth, getMe);
UserRouter.get("/sessions", requireAuth, getSessions);
UserRouter.post("/sessions/revoke-others", requireAuth, revokeOtherSessions);
UserRouter.delete("/sessions/:sessionId", requireAuth, revokeSession);
UserRouter.patch("/profile", requireAuth, updateProfile);
UserRouter.patch("/profile/preferences", requireAuth, updateMeetingPreferences);
UserRouter.delete("/account", requireAuth, deleteAccount);
UserRouter.post("/profile/email", requireAuth, requestEmailChange);
UserRouter.put("/profile/avatar", requireAuth, updateAvatar);
UserRouter.delete("/profile/avatar", requireAuth, removeAvatar);
UserRouter.post("/resend-verification", requireAuth, resendVerification);
UserRouter.post("/verify-email", verifyEmail);
UserRouter.post("/forgot-password", forgotPassword);
UserRouter.post("/reset-password/check", checkResetToken);
UserRouter.post("/reset-password", resetPassword);
UserRouter.post("/set-password", requireAuth, setPassword);
UserRouter.post("/change-password", requireAuth, changePassword);

// Google sign-in & connected account management (Tasks 3.1–3.6)
UserRouter.get("/auth/google/start", startGoogleSignIn);
UserRouter.get("/auth/google/link", startGoogleLink);
UserRouter.post("/auth/google/unlink", requireAuth, unlinkGoogle);
UserRouter.get("/auth/google/callback", googleCallback);
UserRouter.post("/auth/google/complete-email/send", sendPendingOAuthEmail);
UserRouter.post("/auth/google/complete-email/verify", verifyPendingOAuthEmail);

UserRouter.post("/add-to-activity", requireAuth, addToHistory);
UserRouter.get("/get-all-activity", requireAuth, getUserHistory);
export default UserRouter;
