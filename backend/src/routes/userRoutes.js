import { Router } from "express";
import {
  login,
  register,
  refreshSession,
  getMe,
  resendVerification,
  verifyEmail,
  forgotPassword,
  checkResetToken,
  resetPassword,
  changePassword,
  logout,
  logoutAll,
  addToHistory,
  getUserHistory
} from "../controllers/userController.js";
import { requireAuth } from "../middleware/auth.js";

const UserRouter = Router();

// Auth Routes
UserRouter.post("/login", login);
UserRouter.post("/register", register);
UserRouter.post("/refresh", refreshSession);
UserRouter.post("/logout", logout);
UserRouter.post("/logout-all", requireAuth, logoutAll);
UserRouter.get("/me", requireAuth, getMe);
UserRouter.post("/resend-verification", requireAuth, resendVerification);
UserRouter.post("/verify-email", verifyEmail);
UserRouter.post("/forgot-password", forgotPassword);
UserRouter.post("/reset-password/check", checkResetToken);
UserRouter.post("/reset-password", resetPassword);
UserRouter.post("/change-password", requireAuth, changePassword);

UserRouter.post("/add-to-activity", requireAuth, addToHistory);
UserRouter.get("/get-all-activity", requireAuth, getUserHistory);
export default UserRouter;
