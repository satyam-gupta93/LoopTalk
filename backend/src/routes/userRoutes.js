import { Router } from "express";
import {
  login,
  register,
  refreshSession,
  getMe,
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

UserRouter.post("/add-to-activity", requireAuth, addToHistory);
UserRouter.get("/get-all-activity", requireAuth, getUserHistory);
export default UserRouter;
