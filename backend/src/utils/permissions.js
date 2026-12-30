// Task 7.2 — Central host & co-host permission enforcement.
// Used by both REST endpoints and Socket.IO handlers so enforcement applies regardless of trigger.

import { ROLES, isPrivilegedRole } from "./roles.js";

export const PERMISSION_DENIED_MESSAGE = "You don't have permission to do that.";

export const ACTIONS = Object.freeze({
  // Host and co-host actions
  MUTE_PARTICIPANT: "mute-participant",
  STOP_VIDEO: "stop-video",
  STOP_SCREEN_SHARE: "stop-screen-share",
  SPOTLIGHT_PARTICIPANT: "spotlight-participant",
  REMOVE_PARTICIPANT: "remove-participant",
  BAN_PARTICIPANT: "ban-participant",
  LOCK_MEETING: "lock-meeting",
  CHANGE_SETTINGS: "change-settings",
  MANAGE_WAITING_ROOM: "manage-waiting-room",
  RENAME_PARTICIPANT: "rename-participant",
  LOWER_HANDS: "lower-hands",
  MANAGE_POLLS: "manage-polls",
  MANAGE_QUESTIONS: "manage-questions",
  MANAGE_TIMER: "manage-timer",
  MANAGE_AGENDA: "manage-agenda",
  CLEAR_WHITEBOARD: "clear-whiteboard",

  // Host-only actions
  MANAGE_COHOSTS: "manage-cohosts",
  TRANSFER_HOST: "transfer-host",
  END_MEETING: "end-meeting",
  RESTART_MEETING: "restart-meeting",
  VIEW_ATTENDANCE: "view-attendance",
  VIEW_POLL_HISTORY: "view-poll-history",
  VIEW_QUESTION_HISTORY: "view-question-history",
  VIEW_NOTES_HISTORY: "view-notes-history",
  VIEW_WHITEBOARD_HISTORY: "view-whiteboard-history",
});

const HOST_ONLY_ACTIONS = new Set([
  ACTIONS.MANAGE_COHOSTS,
  ACTIONS.TRANSFER_HOST,
  ACTIONS.END_MEETING,
  ACTIONS.RESTART_MEETING,
  ACTIONS.VIEW_ATTENDANCE,
  ACTIONS.VIEW_POLL_HISTORY,
  ACTIONS.VIEW_QUESTION_HISTORY,
  ACTIONS.VIEW_NOTES_HISTORY,
  ACTIONS.VIEW_WHITEBOARD_HISTORY,
]);

const PRIVILEGED_ACTIONS = new Set([
  ACTIONS.MUTE_PARTICIPANT,
  ACTIONS.STOP_VIDEO,
  ACTIONS.STOP_SCREEN_SHARE,
  ACTIONS.SPOTLIGHT_PARTICIPANT,
  ACTIONS.REMOVE_PARTICIPANT,
  ACTIONS.BAN_PARTICIPANT,
  ACTIONS.LOCK_MEETING,
  ACTIONS.CHANGE_SETTINGS,
  ACTIONS.MANAGE_WAITING_ROOM,
  ACTIONS.RENAME_PARTICIPANT,
  ACTIONS.LOWER_HANDS,
  ACTIONS.MANAGE_POLLS,
  ACTIONS.MANAGE_QUESTIONS,
  ACTIONS.MANAGE_TIMER,
  ACTIONS.MANAGE_AGENDA,
  ACTIONS.CLEAR_WHITEBOARD,
]);

export const canPerformAction = ({
  actorRole,
  action,
  targetRole = null,
  isSelf = false,
} = {}) => {
  if (!actorRole || !action) return false;

  if (HOST_ONLY_ACTIONS.has(action)) {
    return actorRole === ROLES.HOST;
  }

  if (!PRIVILEGED_ACTIONS.has(action) || !isPrivilegedRole(actorRole)) {
    return false;
  }

  // Nobody can remove or ban themselves, and co-hosts cannot remove or ban the host.
  if (action === ACTIONS.REMOVE_PARTICIPANT || action === ACTIONS.BAN_PARTICIPANT) {
    if (isSelf) return false;
    if (targetRole === ROLES.HOST) return false;
  }

  // Co-hosts cannot mute, turn off video, or stop screen share for the host.
  if (
    (action === ACTIONS.MUTE_PARTICIPANT ||
      action === ACTIONS.STOP_VIDEO ||
      action === ACTIONS.STOP_SCREEN_SHARE) &&
    actorRole === ROLES.COHOST &&
    targetRole === ROLES.HOST
  ) {
    return false;
  }

  return true;
};

export const assertPermission = (params) => {
  if (canPerformAction(params)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: "FORBIDDEN",
    message: PERMISSION_DENIED_MESSAGE,
  };
};

// Task 7.3 — Participant & guest rights gated by meeting settings.
// Host and co-hosts can always perform these; participants and guests follow the meeting settings.
export const PARTICIPANT_RIGHTS = Object.freeze({
  CHAT: "chat",
  UNMUTE: "unmute",
  SCREEN_SHARE: "screenShare",
  RENAME: "rename",
  REACT: "react",
  ASK: "ask",
  EDIT_NOTES: "editNotes",
  TICK_AGENDA: "tickAgenda",
  DRAW: "draw",
});

const RIGHT_SETTING_MAP = Object.freeze({
  [PARTICIPANT_RIGHTS.CHAT]: {
    settingKey: "allowChat",
    message: "The host has disabled chat.",
  },
  [PARTICIPANT_RIGHTS.UNMUTE]: {
    settingKey: "allowSelfUnmute",
    message: "The host has disabled unmuting.",
  },
  [PARTICIPANT_RIGHTS.SCREEN_SHARE]: {
    settingKey: "allowScreenShare",
    message: "The host has disabled screen sharing.",
  },
  [PARTICIPANT_RIGHTS.RENAME]: {
    settingKey: "allowSelfRename",
    message: "The host has disabled renaming.",
  },
  [PARTICIPANT_RIGHTS.REACT]: {
    settingKey: "allowReactions",
    message: "The host has disabled reactions.",
  },
  [PARTICIPANT_RIGHTS.ASK]: {
    settingKey: "allowQuestions",
    message: "The host has disabled questions.",
  },
  [PARTICIPANT_RIGHTS.EDIT_NOTES]: {
    settingKey: "notesEdit",
    message: "Only the host can edit notes.",
  },
  // Task 23.2 — Follows the notes setting; there is no separate one.
  [PARTICIPANT_RIGHTS.TICK_AGENDA]: {
    settingKey: "notesEdit",
    message: "Only the host can tick agenda items.",
  },
  [PARTICIPANT_RIGHTS.DRAW]: {
    settingKey: "whiteboardEdit",
    message: "Only the host can draw.",
  },
});

export const canParticipantDo = ({ role, settings = {}, right } = {}) => {
  const config = RIGHT_SETTING_MAP[right];
  if (!config) return false;
  if (isPrivilegedRole(role)) return true;
  return settings?.[config.settingKey] !== false;
};

export const assertParticipantRight = ({ role, settings = {}, right } = {}) => {
  const config = RIGHT_SETTING_MAP[right];
  if (!config) {
    return { allowed: false, code: "UNKNOWN_ACTION", message: "Unknown action." };
  }
  if (isPrivilegedRole(role) || settings?.[config.settingKey] !== false) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: "SETTING_DISABLED",
    message: config.message,
  };
};
