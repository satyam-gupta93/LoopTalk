import { HostActionLog } from "../models/hostActionLogModel.js";

// Recording must never block or break the host action itself, so failures are only logged.
export const recordHostAction = ({
  meetingCode,
  action,
  actor = {},
  target = null,
  details = null,
}) => {
  if (!meetingCode || !action) return;
  HostActionLog.create({
    meetingCode: String(meetingCode).toLowerCase(),
    action,
    actorUserId: actor.userId || null,
    actorGuestId: actor.guestId || null,
    actorName: actor.name || null,
    actorRole: actor.role || null,
    targetUserId: target?.userId || null,
    targetGuestId: target?.guestId || null,
    targetName: target?.name || null,
    details,
  }).catch((err) => console.error("Failed to record host action:", err));
};
