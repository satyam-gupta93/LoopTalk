import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  createMeeting,
  getMeetingPreview,
  issueGuestPass,
  getMeetingHistory,
  getMeetingAttendance,
  getMeetingPolls,
  getMeetingQuestions,
  getMeetingNotes,
  getMeetingWhiteboard,
  hideMeetingFromHistory,
  endMeeting,
  restartMeeting,
  updateMeetingSettings,
  getMeetingPassword,
} from "../controllers/meetingController.js";

const MeetingRouter = Router();

// Task 5.1 & 5.2 — Instant meeting creation & create with settings (requires sign-in).
MeetingRouter.post("/", requireAuth, createMeeting);

// Task 5.8 — User's meeting history & per-user hide action (must be before /:code routes).
MeetingRouter.get("/history", requireAuth, getMeetingHistory);
MeetingRouter.delete("/history/:code", requireAuth, hideMeetingFromHistory);

// Task 5.4 — Meeting preview & pre-join checks (public so direct links work for guests too).
MeetingRouter.get("/:code/preview", getMeetingPreview);

// Task 6.1 — Guest pass for visitors without an account (only when the host allows guests).
MeetingRouter.post("/:code/guest-pass", issueGuestPass);

// Task 5.5 — Host lifecycle actions (end for everyone, start again).
MeetingRouter.post("/:code/end", requireAuth, endMeeting);
MeetingRouter.post("/:code/restart", requireAuth, restartMeeting);

// Task 5.6 — Host & co-hosts update settings before or during the meeting.
MeetingRouter.patch("/:code/settings", requireAuth, updateMeetingSettings);

// Task 10.2 — Host & co-hosts view the current meeting password.
MeetingRouter.get("/:code/password", requireAuth, getMeetingPassword);

// Task 5.9 — Host-only attendance report.
MeetingRouter.get("/:code/attendance", requireAuth, getMeetingAttendance);

// Task 20.4 — Host-only results of the meeting's finished polls.
MeetingRouter.get("/:code/polls", requireAuth, getMeetingPolls);

// Task 21.3 — Host-only list of the questions asked in the meeting.
MeetingRouter.get("/:code/questions", requireAuth, getMeetingQuestions);

// Task 23.3 — Host-only notes and agenda saved when the meeting ended.
MeetingRouter.get("/:code/notes", requireAuth, getMeetingNotes);

// Task 24.3 — Host-only whiteboard saved when the meeting ended.
MeetingRouter.get("/:code/whiteboard", requireAuth, getMeetingWhiteboard);

export default MeetingRouter;
