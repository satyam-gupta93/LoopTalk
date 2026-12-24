// Feature 7 — Meeting roles: "host" | "cohost" | "participant" | "guest".
// A meeting always has at most one host (the single `hostId` field), and only registered users can hold it.

export const ROLES = Object.freeze({
  HOST: "host",
  COHOST: "cohost",
  PARTICIPANT: "participant",
  GUEST: "guest",
});

const idOf = (value) => (value?._id ? value._id.toString() : value?.toString() || null);

export const resolveRole = (meeting, { userId = null, guestId = null } = {}) => {
  if (!meeting) return userId ? ROLES.PARTICIPANT : ROLES.GUEST;

  if (userId) {
    const id = String(userId);
    if (idOf(meeting.hostId) === id) return ROLES.HOST;
    if ((meeting.coHostIds || []).some((coHostId) => idOf(coHostId) === id)) return ROLES.COHOST;
    return ROLES.PARTICIPANT;
  }

  if (guestId && (meeting.coHostGuestIds || []).includes(String(guestId))) {
    return ROLES.COHOST;
  }
  return ROLES.GUEST;
};

export const isPrivilegedRole = (role) => role === ROLES.HOST || role === ROLES.COHOST;

// Guests (no registered account) can never be host.
export const canBecomeHost = ({ userId = null } = {}) => Boolean(userId);

/**
 * Makes `userId` the single host of the meeting document (not saved).
 * Clears them from the co-host list so nobody holds both roles.
 */
export const assignHost = (meeting, { userId = null, guestId = null } = {}) => {
  if (!canBecomeHost({ userId, guestId })) {
    const err = new Error("Guests cannot become host.");
    err.code = "GUEST_CANNOT_BE_HOST";
    throw err;
  }
  const id = String(userId);
  meeting.hostId = userId;
  meeting.coHostIds = (meeting.coHostIds || []).filter((coHostId) => idOf(coHostId) !== id);
  return meeting;
};
