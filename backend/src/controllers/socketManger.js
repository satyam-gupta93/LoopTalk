// import { Server } from "socket.io";

// let connections = {};
// let messages = {};
// let timeOnline = {};


// const connectToSocket = (server) => {
//    const io = new Server(server, {
//         cors: {
//             origin: "*",
//             methods: ["GET", "POST"],
//             allowedHeaders: ["*"],
//             credentials: true
//         }
//     });


//     io.on("connection", (socket) => {

//         console.log("SOMETHING CONNECTED")

//         socket.on("join-call", (path) => {

//             if (connections[path] === undefined) {
//                 connections[path] = []
//             }
//             connections[path].push(socket.id)

//             timeOnline[socket.id] = new Date();

//             for (let a = 0; a < connections[path].length; a++) {
//                 io.to(connections[path][a]).emit("user-joined", socket.id, connections[path])
//             }

//             if (messages[path] !== undefined) {
//                 for (let a = 0; a < messages[path].length; ++a) {
//                     io.to(socket.id).emit("chat-message", messages[path][a]['data'],
//                         messages[path][a]['sender'], messages[path][a]['socket-id-sender'])
//                 }
//             }

//         })

//         socket.on("signal", (toId, message) => {
//             io.to(toId).emit("signal", socket.id, message);
//         })

//         socket.on("chat-message", (data, sender) => {

//             const [matchingRoom, found] = Object.entries(connections)
//                 .reduce(([room, isFound], [roomKey, roomValue]) => {


//                     if (!isFound && roomValue.includes(socket.id)) {
//                         return [roomKey, true];
//                     }

//                     return [room, isFound];

//                 }, ['', false]);

//             if (found === true) {
//                 if (messages[matchingRoom] === undefined) {
//                     messages[matchingRoom] = []
//                 }

//                 messages[matchingRoom].push({ 'sender': sender, "data": data, "socket-id-sender": socket.id })
//                 console.log("message", matchingRoom, ":", sender, data)

//                 connections[matchingRoom].forEach((elem) => {
//                     io.to(elem).emit("chat-message", data, sender, socket.id)
//                 })
//             }

//         })

//         socket.on("disconnect", () => {

//             var diffTime = Math.abs(timeOnline[socket.id] - new Date())

//             var key

//             for (const [k, v] of JSON.parse(JSON.stringify(Object.entries(connections)))) {

//                 for (let a = 0; a < v.length; ++a) {
//                     if (v[a] === socket.id) {
//                         key = k

//                         for (let a = 0; a < connections[key].length; ++a) {
//                             io.to(connections[key][a]).emit('user-left', socket.id)
//                         }

//                         var index = connections[key].indexOf(socket.id)

//                         connections[key].splice(index, 1)


//                         if (connections[key].length === 0) {
//                             delete connections[key]
//                         }
//                     }
//                 }

//             }


//         })


//     })


//     return io;
// };

// export default connectToSocket;


import { Server } from "socket.io";
import { Meeting } from "../models/meetingModel.js";
import { User } from "../models/userModel.js";
import { MEETING_CODE_REGEX } from "../utils/meetingCode.js";
import { verifyAccessToken } from "../utils/session.js";
import { recordJoin, recordLeave } from "../utils/attendance.js";
import { runOrderedJoinChecks } from "../utils/joinChecks.js";
import { validateGuestName } from "../utils/guestPass.js";
import { isPrivilegedRole, ROLES } from "../utils/roles.js";
import {
    ACTIONS,
    PARTICIPANT_RIGHTS,
    PERMISSION_DENIED_MESSAGE,
    assertPermission,
    assertParticipantRight,
} from "../utils/permissions.js";
import { recordHostAction } from "../utils/hostActionLog.js";
import { addMinute, pauseTimer, resetTimer, resumeTimer, startTimer } from "../utils/meetingTimer.js";
import {
    addAgendaItem,
    editAgendaItem,
    moveAgendaItem,
    removeAgendaItem,
    tickAgendaItem,
} from "../utils/agenda.js";
import { catchUpNotes, editNotes } from "../utils/meetingNotes.js";
import { saveSessionNotes } from "../utils/sessionNotes.js";
import { saveSessionWhiteboard } from "../utils/sessionWhiteboards.js";
import {
    addStroke,
    changeStrokes,
    clearWhiteboard,
    cutStrokes,
    duplicateStrokes,
    editText,
    eraseStrokes,
    getWhiteboardForClient,
    setBackground,
    readStrokePreview,
    undoChange,
    redoChange,
} from "../utils/whiteboard.js";
import { isAllowedReaction } from "../utils/reactions.js";
import {
    castPollVote,
    deletePollDraft,
    endActivePollForMeeting,
    endPoll,
    findPollWithOwnVote,
    getPollResults,
    launchPollDraft,
    listPolls,
    savePollDraft,
    sharePollResults,
} from "../utils/polls.js";
import {
    QUESTION_LIMIT,
    QUESTION_RATE_LIMITED,
    askQuestion,
    closeQuestion,
    listQuestions,
    questionForClient,
    setHighlight,
    setUpvote,
    validateQuestion,
} from "../utils/questions.js";
import {
    clearRoomState,
    clearSocketFromRoomState,
    getNotesToSave,
    getRoomNotes,
    getRoomState,
    getRoomStateSnapshot,
    getRoomWhiteboard,
    getWhiteboardToSave,
    isHandRaised,
    lowerAllHands,
    rememberDroppedHand,
    restoreHand,
    setHandRaised,
    setWhiteboardOpen,
    setWhiteboardView,
    updateRoomState,
} from "../utils/roomState.js";
import jwt from "jsonwebtoken";

let connections = {};
let messages = {};
let timeOnline = {};
// Store participant names
let participants = {};
// Task 7.1 — Role of every admitted socket, per meeting code: code -> { socketId: role }.
const participantRoles = {};
// Task 13.8 — Keep at most 200 chat messages per room for late joiners & deduplicate retries.
const MAX_CHAT_HISTORY = 200;
const seenChatMessageIds = new Map(); // roomKey -> Set<id>
// Task 12.1 / 12.2 — Live mic/camera/screen-share status and avatars per meeting code.
const participantMediaStatus = {};
const participantAvatars = {};
// Task 5.5 — Track 5-minute empty-room timers per meeting code.
const emptyRoomTimers = new Map();
const EMPTY_ROOM_TIMEOUT_MS = 5 * 60 * 1000;
let ioInstance = null;
// Signed-in user behind each socket (from the access token sent with join-call).
const socketUserIds = {};
// Task 6.3 — Each socket belongs to at most one meeting code at a time.
const socketRoom = {};
// Task 5.7 — Track active attendance key and explicit leave reason per socket.
const socketAttendance = {};
const socketLeaveReason = {};
// Task 5.6 — Roles and settings per meeting code, kept in sync with settings updates.
const meetingCache = new Map();
// Task 6.2 / Feature 8 — Sockets currently waiting in a meeting's waiting room.
const waitingRoomSockets = new Map(); // code -> Map(socketId -> { socketId, path, displayName, userId, guest })
// Task 6.5 — Remember admitted participants (skip waiting room on later rejoin) and 30s reconnect grace.
const admittedParticipants = new Map(); // code -> Set(participantKey)
const reconnectGrace = new Map(); // `${code}:${participantKey}` -> { expiresAt, userId, guest, displayName }
// Task 8.5 — 1-minute cooldown after being denied from a meeting's waiting room.
const deniedWaitingCooldowns = new Map(); // `${code}:${participantKey}` -> { expiresAt, customMessage }
const DENY_COOLDOWN_MS = 60 * 1000;
const socketIdentity = {}; // socketId -> { participantKey, userId, guest, displayName }
const RECONNECT_GRACE_MS = 30 * 1000;

// Task 6.6 — Per-socket sliding-window rate limiter to slow down rapid spam without silent drops.
const socketActionTimestamps = new Map(); // `${socketId}:${action}` -> number[]

const checkSocketRateLimit = (socketId, action, { max, windowMs }) => {
    const key = `${socketId}:${action}`;
    const now = Date.now();
    const recent = (socketActionTimestamps.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= max) {
        socketActionTimestamps.set(key, recent);
        return false;
    }
    recent.push(now);
    socketActionTimestamps.set(key, recent);
    return true;
};

const clearSocketRateLimits = (socketId) => {
    const prefix = `${socketId}:`;
    for (const key of socketActionTimestamps.keys()) {
        if (key.startsWith(prefix)) socketActionTimestamps.delete(key);
    }
};

const safeAck = (ack, payload) => {
    if (typeof ack === "function") {
        try {
            ack(payload);
        } catch {
            // Client disconnected before ack.
        }
    }
};

const getParticipantKey = (userId, guest) => {
    if (userId) return `user:${String(userId)}`;
    if (guest?.guestId) return `guest:${guest.guestId}`;
    return null;
};

const consumeReconnectGrace = (code, participantKey) => {
    if (!code || !participantKey) return null;
    const key = `${code}:${participantKey}`;
    const entry = reconnectGrace.get(key);
    if (!entry) return null;
    reconnectGrace.delete(key);
    return entry.expiresAt >= Date.now() ? entry : null;
};

const hasBeenAdmitted = (code, participantKey) =>
    Boolean(code && participantKey && admittedParticipants.get(code)?.has(participantKey));

// Task 8.7 — Waiting requests expire after 10 minutes; a dropped connection (e.g. refresh)
// keeps the person's queue place for a short window so they rejoin at the same position.
const WAITING_EXPIRY_MS = 10 * 60 * 1000;
const WAITING_PLACE_MEMORY_MS = 60 * 1000;
const WAITING_EXPIRED_MESSAGE = "No one responded. Please try again later.";
const waitingPlaceMemory = new Map(); // `${code}:${participantKey}` -> { joinedAt, rememberedAt }

const clearWaitingTimer = (entry) => {
    if (entry?.expiryTimer) {
        clearTimeout(entry.expiryTimer);
        entry.expiryTimer = null;
    }
};

const rememberWaitingPlace = (code, entry) => {
    const participantKey = getParticipantKey(entry.userId, entry.guest);
    if (!participantKey) return;
    const memKey = `${code}:${participantKey}`;
    waitingPlaceMemory.set(memKey, { joinedAt: entry.joinedAt, rememberedAt: Date.now() });
    setTimeout(() => {
        const current = waitingPlaceMemory.get(memKey);
        if (current && Date.now() - current.rememberedAt >= WAITING_PLACE_MEMORY_MS) {
            waitingPlaceMemory.delete(memKey);
        }
    }, WAITING_PLACE_MEMORY_MS + 1000);
};

const consumeWaitingPlace = (code, participantKey) => {
    if (!participantKey) return null;
    const memKey = `${code}:${participantKey}`;
    const remembered = waitingPlaceMemory.get(memKey);
    waitingPlaceMemory.delete(memKey);
    if (!remembered || Date.now() - remembered.rememberedAt > WAITING_PLACE_MEMORY_MS) return null;
    return remembered;
};

const removeFromWaitingRoom = (socketId, { remember = false } = {}) => {
    for (const [code, entries] of waitingRoomSockets.entries()) {
        const entry = entries.get(socketId);
        if (!entry) continue;
        entries.delete(socketId);
        clearWaitingTimer(entry);
        if (remember) rememberWaitingPlace(code, entry);
        if (entries.size === 0) {
            waitingRoomSockets.delete(code);
        }
        broadcastWaitingListToPrivileged(code);
    }
};

const expireWaitingEntry = (code, socketId, entry) => {
    const waiting = waitingRoomSockets.get(code);
    if (waiting?.get(socketId) !== entry) return;
    waiting.delete(socketId);
    entry.expiryTimer = null;
    if (waiting.size === 0) waitingRoomSockets.delete(code);
    ioInstance?.to(socketId).emit("waiting-room-expired", { code, message: WAITING_EXPIRED_MESSAGE });
    broadcastWaitingListToPrivileged(code);
};

// Task 8.2 — Serialize waiting queue and notify hosts/co-hosts only.
const serializeWaitingList = (code) => {
    const entries = waitingRoomSockets.get(code);
    if (!entries) return [];
    return [...entries.values()]
        .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))
        .map((e) => ({
            socketId: e.socketId,
            displayName: e.displayName,
            avatar: e.avatar || null,
            isGuest: Boolean(e.guest),
            joinedAt: e.joinedAt || Date.now(),
        }));
};

const sendWaitingListToSocket = (socketId, code, { arrival = null } = {}) => {
    const roles = participantRoles[code];
    const allowed = Boolean(roles && isPrivilegedRole(roles[socketId]));
    const waitingList = allowed ? serializeWaitingList(code) : [];
    ioInstance?.to(socketId).emit("waiting-room-updated", {
        code,
        waitingList,
        count: waitingList.length,
        arrival: allowed ? arrival : null,
    });
};

const broadcastWaitingListToPrivileged = (code, { arrival = null } = {}) => {
    const roles = participantRoles[code];
    if (!roles) return;
    const waitingList = serializeWaitingList(code);
    for (const sid of connections[code] || []) {
        if (isPrivilegedRole(roles[sid])) {
            ioInstance?.to(sid).emit("waiting-room-updated", {
                code,
                waitingList,
                count: waitingList.length,
                arrival,
            });
        }
    }
};

// Task 8.4 / 8.6 — Admit everyone currently waiting in a meeting at once.
const admitAllWaitingInRoom = (code) => {
    if (!code) return 0;
    const key = code.toLowerCase();
    const waiting = waitingRoomSockets.get(key);
    if (!waiting || waiting.size === 0) return 0;

    const entries = [...waiting.values()];
    waitingRoomSockets.delete(key);

    if (!admittedParticipants.has(key)) {
        admittedParticipants.set(key, new Set());
    }
    const admittedSet = admittedParticipants.get(key);

    for (const entry of entries) {
        clearWaitingTimer(entry);
        const participantKey = getParticipantKey(entry.userId, entry.guest);
        if (participantKey) admittedSet.add(participantKey);
        ioInstance?.to(entry.socketId).emit("waiting-room-admitted", { code: key });
    }

    broadcastWaitingListToPrivileged(key);
    return entries.length;
};

// Task 8.1 — Live host/co-host presence for people waiting in the lobby.
const hasPrivilegedPresent = (code) => {
    const roles = participantRoles[code];
    if (!roles) return false;
    return (connections[code] || []).some((sid) => isPrivilegedRole(roles[sid]));
};

const getWaitingStatusPayload = (code) => {
    const hostPresent = hasPrivilegedPresent(code);
    return {
        code,
        hostPresent,
        message: hostPresent
            ? "The host will let you in soon."
            : "Waiting for the host to start this meeting.",
    };
};

const broadcastWaitingHostPresence = (code) => {
    const waiting = waitingRoomSockets.get(code);
    if (!waiting || waiting.size === 0) return;
    const payload = getWaitingStatusPayload(code);
    for (const waitingSocketId of waiting.keys()) {
        ioInstance?.to(waitingSocketId).emit("waiting-room-status", payload);
    }
};

const loadMeetingIntoCache = async (code) => {
    const meeting = await Meeting.findOne({ code }).select("hostId coHostIds coHostGuestIds settings");
    if (!meeting) return null;
    const entry = {
        meetingId: String(meeting._id),
        hostId: meeting.hostId ? String(meeting.hostId) : null,
        coHostIds: (meeting.coHostIds || []).map(String),
        coHostGuestIds: (meeting.coHostGuestIds || []).map(String),
        settings: meeting.settings?.toObject ? meeting.settings.toObject() : { ...meeting.settings },
    };
    meetingCache.set(code, entry);
    return entry;
};

const isPrivilegedSocket = (socketId, code) => {
    const entry = meetingCache.get(code);
    if (!entry) return isPrivilegedRole(participantRoles[code]?.[socketId]);
    const userId = socketUserIds[socketId];
    if (userId) return entry.hostId === userId || entry.coHostIds.includes(userId);
    const guestId = socketIdentity[socketId]?.guest?.guestId;
    return Boolean(guestId && (entry.coHostGuestIds || []).includes(String(guestId)));
};

// Task 7.2 — Enforce host & co-host permissions on any restricted socket action.
const requireSocketPermission = (socketId, roomCode, action, { targetSocketId = null, ack = null } = {}) => {
    const actorRole = roomCode ? participantRoles[roomCode]?.[socketId] || null : null;
    const targetRole =
        roomCode && targetSocketId ? participantRoles[roomCode]?.[targetSocketId] || null : null;
    const isSelf = Boolean(targetSocketId && targetSocketId === socketId);

    const perm = assertPermission({ actorRole, action, targetRole, isSelf });
    if (!perm.allowed) {
        const denial = { ok: false, action, code: perm.code, message: perm.message };
        ioInstance?.to(socketId).emit("permission-denied", denial);
        safeAck(ack, denial);
        return false;
    }
    return true;
};

// Task 9.10 — Identity snapshots for the host action audit log.
const describeSocket = (socketId, roomCode) => {
    const identity = socketIdentity[socketId];
    return {
        userId: identity?.userId ? String(identity.userId) : null,
        guestId: !identity?.userId && identity?.guest?.guestId ? String(identity.guest.guestId) : null,
        name: participants[roomCode]?.[socketId] || identity?.displayName || null,
        role: participantRoles[roomCode]?.[socketId] || null,
    };
};

const logSocketHostAction = (actorSocketId, roomCode, action, targetSocketId = null, details = null) => {
    recordHostAction({
        meetingCode: roomCode,
        action,
        actor: describeSocket(actorSocketId, roomCode),
        target: targetSocketId ? describeSocket(targetSocketId, roomCode) : null,
        details,
    });
};

// Task 9.10 — Several managers acting on the same person at once: only the first remove/ban proceeds.
const pendingTargetActions = new Set();

// Task 7.3 — Enforce participant & guest rights against live meeting settings.
const checkParticipantRightForSocket = (socketId, roomCode, right) => {
    const role = roomCode ? participantRoles[roomCode]?.[socketId] || null : null;
    const settings = roomCode ? meetingCache.get(roomCode)?.settings || {} : {};
    return assertParticipantRight({ role, settings, right });
};

const getSocketIdsForCode = (code) => {
    const ids = [];
    for (const [roomKey, sockets] of Object.entries(connections)) {
        if (extractCodeFromRoomKey(roomKey) === code) ids.push(...sockets);
    }
    return ids;
};

const broadcastMeetingSettings = (code, payload) => {
    if (!code) return;
    const key = code.toLowerCase();
    const entry = meetingCache.get(key);
    if (entry) entry.settings = { ...entry.settings, ...payload.settings };
    const peerIds = getSocketIdsForCode(key);
    for (const socketId of peerIds) {
        ioInstance?.to(socketId).emit("meeting-settings-updated", { code: key, ...payload });
    }

    // Task 16.6 — Server-side enforcement: turning off allowScreenShare stops non-privileged shares immediately.
    if (payload?.settings?.allowScreenShare === false) {
        const activeSharer = getRoomState(key).activeSharer;
        const sharerId = activeSharer?.socketId;
        if (sharerId && !isPrivilegedRole(participantRoles[key]?.[sharerId])) {
            const snapshot = updateRoomState(key, { activeSharer: null });
            if (participantMediaStatus[key]?.[sharerId]) {
                participantMediaStatus[key][sharerId] = {
                    ...participantMediaStatus[key][sharerId],
                    screenSharing: false,
                    screenStreamId: null,
                };
            }
            ioInstance?.to(sharerId).emit("screen-share-stopped", {
                reason: "setting-disabled",
                message: "The host turned off screen sharing.",
            });
            for (const peerId of peerIds) {
                if (participantMediaStatus[key]?.[sharerId]) {
                    ioInstance?.to(peerId).emit("media-status-updated", {
                        socketId: sharerId,
                        status: participantMediaStatus[key][sharerId],
                    });
                }
                ioInstance?.to(peerId).emit("room-state", snapshot);
            }
        }
    }
};

// Task 20.1 — Polls are stored by meeting id, which the cache holds once the meeting has loaded.
const getMeetingId = async (code) =>
    meetingCache.get(code)?.meetingId || (await loadMeetingIntoCache(code))?.meetingId || null;

// Sends the poll list to the given sockets. Anyone who isn't host or co-host gets an empty list,
// so a demoted co-host's screen is cleared.
const sendPolls = async (code, socketIds) => {
    try {
        const roles = participantRoles[code] || {};
        const needsList = socketIds.some((sid) => isPrivilegedRole(roles[sid]));
        const meetingId = needsList ? await getMeetingId(code) : null;
        const polls = meetingId ? await listPolls(meetingId) : [];
        for (const sid of socketIds) {
            const allowed = isPrivilegedRole(participantRoles[code]?.[sid]);
            ioInstance?.to(sid).emit("polls-updated", { polls: allowed ? polls : [] });
        }
    } catch (err) {
        console.error("Failed to send polls:", err);
    }
};

const sendPollsToPrivileged = (code) =>
    sendPolls(code, (connections[code] || []).filter((sid) => isPrivilegedRole(participantRoles[code]?.[sid])));

// Task 20.3 — Host and co-hosts always get live results; everyone else gets totals only, once shared.
const sendPollResults = async (code) => {
    const pollId = getRoomState(code).activePoll?.id;
    const meetingId = pollId ? await getMeetingId(code) : null;
    if (!meetingId) return;
    const present = new Map();
    for (const sid of connections[code] || []) {
        const key = socketIdentity[sid]?.participantKey;
        if (key) present.set(key, participants[code]?.[sid] || socketIdentity[sid].displayName);
    }
    const results = await getPollResults({ meetingId, pollId, present });
    if (!results) return;
    for (const sid of connections[code] || []) {
        if (isPrivilegedRole(participantRoles[code]?.[sid])) {
            ioInstance?.to(sid).emit("poll-results", results.hostView);
        } else if (results.shared) {
            ioInstance?.to(sid).emit("poll-results", results.totals);
        }
    }
};

// Changes that arrive close together share one update, sent within about a third of a second.
// Updates run one at a time per meeting, so an older list or count can never overwrite a newer one.
const ROOM_UPDATE_DELAY_MS = 300;
const createRoomUpdater = (send, label) => {
    const jobs = new Map(); // code -> { again }
    const schedule = (code) => {
        const running = jobs.get(code);
        if (running) {
            running.again = true;
            return;
        }
        const job = { again: false };
        jobs.set(code, job);
        setTimeout(async () => {
            job.again = false;
            try {
                await send(code);
            } catch (err) {
                console.error(`Failed to send ${label}:`, err);
            }
            jobs.delete(code);
            if (job.again) schedule(code);
        }, ROOM_UPDATE_DELAY_MS);
    };
    return schedule;
};

const queuePollResults = createRoomUpdater(sendPollResults, "poll results");
const schedulePollResults = (code) => {
    if (getRoomState(code).activePoll) queuePollResults(code);
};

// Task 21.1 — Sends everyone this session's questions, on join and after every change.
const scheduleQuestions = createRoomUpdater(async (code) => {
    if (!connections[code]?.length) return;
    const meetingId = await getMeetingId(code);
    if (!meetingId) return;
    const { questions, highlightedId } = await listQuestions(meetingId);
    for (const sid of connections[code] || []) {
        const viewer = {
            viewerKey: socketIdentity[sid]?.participantKey,
            canSeeVoters: isPrivilegedRole(participantRoles[code]?.[sid]),
            highlightedId,
        };
        ioInstance?.to(sid).emit("questions-updated", {
            questions: questions.map((question) => questionForClient(question, viewer)),
        });
    }
}, "questions");

// Task 20.2 — Tells someone who just joined or reconnected what they voted. Live room state normally holds
// the active poll already; after a server restart it is empty, so the poll is put back for everyone.
const sendOwnVote = async (code, socketId) => {
    try {
        const participantKey = socketIdentity[socketId]?.participantKey;
        const meetingId = await getMeetingId(code);
        if (!participantKey || !meetingId) return;
        // Task 20.4 — A finished poll stays on screen until the next launch, so it is looked up by id.
        const pollId = getRoomState(code).activePoll?.id;
        const current = await findPollWithOwnVote({ meetingId, participantKey, pollId });
        if (!current || !connections[code]?.includes(socketId)) return;
        ioInstance?.to(socketId).emit("own-vote", { pollId: current.poll.id, optionIds: current.optionIds });
        if (!getRoomState(code).activePoll) {
            const snapshot = updateRoomState(code, { activePoll: current.poll });
            for (const peerId of connections[code]) ioInstance?.to(peerId).emit("room-state", snapshot);
        }
        // They need any results they may see, and the number of people present has changed.
        schedulePollResults(code);
    } catch (err) {
        console.error("Failed to load the active poll:", err);
    }
};

// socketId -> true for guests in the room, so clients can show Guest badges and hide host-only offers.
const getGuestFlags = (code) => {
    const flags = {};
    for (const sid of connections[code] || []) {
        if (socketIdentity[sid]?.guest) flags[sid] = true;
    }
    return flags;
};

const broadcastRoomState = (code, snapshot) => {
    for (const peerId of connections[code] || []) ioInstance?.to(peerId).emit("room-state", snapshot);
};

// Task 7.4 — Broadcast role updates so badges and notices update immediately for everyone.
const broadcastRoleChange = (code, { socketId, role, notice = null, broadcastNotice = null } = {}) => {
    if (!code || !socketId || !role) return;
    const key = code.toLowerCase();
    if (!participantRoles[key]) participantRoles[key] = {};
    participantRoles[key][socketId] = role;

    for (const peerId of getSocketIdsForCode(key)) {
        ioInstance?.to(peerId).emit("role-updated", {
            code: key,
            socketId,
            role,
            roles: participantRoles[key],
            notice: peerId === socketId ? notice : null,
            broadcastNotice: peerId !== socketId ? broadcastNotice : null,
        });
    }
    // Only host and co-hosts can be followed on the whiteboard.
    if (!isPrivilegedRole(role)) {
        const { changed, snapshot } = setWhiteboardOpen(key, { socketId, open: false });
        if (changed) broadcastRoomState(key, snapshot);
    }
    broadcastWaitingHostPresence(key);
    sendWaitingListToSocket(socketId, key);
    sendPolls(key, [socketId]);
    schedulePollResults(key);
    // Task 21.2 — Only host and co-hosts may see who upvoted.
    scheduleQuestions(key);
};

const broadcastMeetingNotice = (code, message) => {
    for (const sid of connections[code] || []) {
        ioInstance?.to(sid).emit("meeting-notice", { message });
    }
};

// Task 7.7 — Automatic host handover after 60s of host absence, and creator return.
const HOST_ABSENCE_MS = 60 * 1000;
const hostAbsenceTimers = new Map(); // code -> timeout
// Meetings whose host is gone but no registered participant could take over (only guests remain).
const hostHandoverPending = new Set();

const isUserPresent = (code, userId) =>
    Boolean(userId) &&
    (connections[code] || []).some((sid) => String(socketIdentity[sid]?.userId || "") === String(userId));

const socketsForUser = (code, userId) =>
    (connections[code] || []).filter((sid) => String(socketIdentity[sid]?.userId || "") === String(userId));

const cancelHostAbsenceTimer = (code) => {
    const timer = hostAbsenceTimers.get(code);
    if (timer) {
        clearTimeout(timer);
        hostAbsenceTimers.delete(code);
    }
};

const scheduleHostHandover = (code) => {
    cancelHostAbsenceTimer(code);
    const timer = setTimeout(() => {
        hostAbsenceTimers.delete(code);
        runHostHandover(code).catch((err) => console.error("Host handover failed:", err));
    }, HOST_ABSENCE_MS);
    hostAbsenceTimers.set(code, timer);
};

const runHostHandover = async (code) => {
    const meeting = await Meeting.findOne({ code })
        .select("hostId creatorId coHostIds hostPreviousRole status");
    if (!meeting || meeting.status === "ended" || !meeting.hostId) return;

    const oldHostId = String(meeting.hostId);
    if (isUserPresent(code, oldHostId)) {
        hostHandoverPending.delete(code);
        return;
    }

    // Earliest join time per registered user present (guests can never be host).
    const presence = new Map();
    for (const sid of connections[code] || []) {
        const uid = socketIdentity[sid]?.userId ? String(socketIdentity[sid].userId) : null;
        if (!uid || uid === oldHostId) continue;
        const joinedAt = timeOnline[sid] ? new Date(timeOnline[sid]).getTime() : Date.now();
        if (!presence.has(uid) || joinedAt < presence.get(uid)) presence.set(uid, joinedAt);
    }

    const coHostIds = (meeting.coHostIds || []).map(String);
    const byLongestPresent = (a, b) => a[1] - b[1];
    const candidates = [...presence.entries()];
    const coHostCandidates = candidates.filter(([uid]) => coHostIds.includes(uid)).sort(byLongestPresent);
    const pick = coHostCandidates[0] || candidates.sort(byLongestPresent)[0];

    if (!pick) {
        if (!hostHandoverPending.has(code) && (connections[code] || []).length > 0) {
            broadcastMeetingNotice(code, "The host has left. There is no host right now.");
        }
        hostHandoverPending.add(code);
        return;
    }

    const newHostId = pick[0];
    const oldIsCreator = meeting.creatorId && String(meeting.creatorId) === oldHostId;
    const nextCoHostIds = coHostIds.filter((id) => id !== newHostId && id !== oldHostId);
    // A temporary host who drops returns to their earlier role; the creator reclaims host on return instead.
    if (!oldIsCreator && meeting.hostPreviousRole === ROLES.COHOST) nextCoHostIds.push(oldHostId);

    const result = await Meeting.updateOne(
        { _id: meeting._id, hostId: meeting.hostId },
        {
            $set: {
                hostId: newHostId,
                coHostIds: nextCoHostIds,
                hostPreviousRole: coHostIds.includes(newHostId) ? ROLES.COHOST : ROLES.PARTICIPANT,
            },
        }
    );
    if (result.modifiedCount === 0) return;

    hostHandoverPending.delete(code);
    const cached = meetingCache.get(code);
    if (cached) {
        cached.hostId = newHostId;
        cached.coHostIds = nextCoHostIds;
    }

    const newHostSockets = socketsForUser(code, newHostId);
    const newHostName = participants[code]?.[newHostSockets[0]] || "Someone";
    for (const sid of newHostSockets) {
        broadcastRoleChange(code, {
            socketId: sid,
            role: ROLES.HOST,
            notice: "The host left, so you are now the host.",
            broadcastNotice: `The host left. ${newHostName} is now the host.`,
        });
    }
};

/**
 * If the original creator rejoins while someone else is temporary host (and hosting was never
 * handed over manually), they regain host and the temporary host returns to their previous role.
 * Returns the demoted temporary host, or null when nothing changed.
 */
const restoreCreatorAsHost = async (code, userId) => {
    if (!userId) return null;
    const meeting = await Meeting.findOne({ code })
        .select("hostId creatorId coHostIds hostPreviousRole hostManuallyTransferred");
    if (
        !meeting?.creatorId ||
        String(meeting.creatorId) !== String(userId) ||
        String(meeting.hostId) === String(userId) ||
        meeting.hostManuallyTransferred
    ) {
        return null;
    }

    const creatorId = String(userId);
    const tempHostId = meeting.hostId ? String(meeting.hostId) : null;
    const tempHostRole = meeting.hostPreviousRole === ROLES.COHOST ? ROLES.COHOST : ROLES.PARTICIPANT;
    const nextCoHostIds = (meeting.coHostIds || [])
        .map(String)
        .filter((id) => id !== creatorId && id !== tempHostId);
    if (tempHostId && tempHostRole === ROLES.COHOST) nextCoHostIds.push(tempHostId);

    const result = await Meeting.updateOne(
        { _id: meeting._id, hostId: meeting.hostId },
        { $set: { hostId: creatorId, coHostIds: nextCoHostIds, hostPreviousRole: null } }
    );
    if (result.modifiedCount === 0) return null;

    cancelHostAbsenceTimer(code);
    hostHandoverPending.delete(code);
    const cached = meetingCache.get(code);
    if (cached) {
        cached.hostId = creatorId;
        cached.coHostIds = nextCoHostIds;
    }
    return { tempHostId, tempHostRole };
};

const extractCodeFromRoomKey = (roomKey) => {
    if (!roomKey) return null;
    const withoutQuery = String(roomKey).split(/[?#]/)[0];
    const segments = withoutQuery.split("/").filter(Boolean);
    const last = segments[segments.length - 1]?.trim().toLowerCase() || "";
    return MEETING_CODE_REGEX.test(last) ? last : null;
};

const cancelEmptyRoomTimer = (code) => {
    if (!code) return;
    const key = code.toLowerCase();
    const timer = emptyRoomTimers.get(key);
    if (timer) {
        clearTimeout(timer);
        emptyRoomTimers.delete(key);
    }
};

const scheduleEmptyRoomEnd = (code) => {
    if (!code) return;
    const key = code.toLowerCase();
    cancelEmptyRoomTimer(key);

    Meeting.updateOne(
        { code: key, status: "live" },
        { $set: { emptySince: new Date() } }
    ).catch((err) => console.error("Failed to set emptySince:", err));

    const timer = setTimeout(async () => {
        emptyRoomTimers.delete(key);
        if (getActiveParticipantCount(key) > 0) return;
        try {
            const ended = await Meeting.findOneAndUpdate(
                { code: key, status: "live" },
                { $set: { status: "ended", endedAt: new Date(), emptySince: null } },
                { new: true }
            ).select("_id endedAt");
            // Task 20.4 — The active poll ends with the meeting.
            if (ended) {
                const notes = getNotesToSave(key);
                const whiteboard = getWhiteboardToSave(key);
                clearRoomState(key);
                await saveSessionNotes({ meetingId: ended._id, endedAt: ended.endedAt, notes });
                await saveSessionWhiteboard({ meetingId: ended._id, endedAt: ended.endedAt, whiteboard });
                await endActivePollForMeeting(ended._id);
            }
        } catch (err) {
            console.error("Failed to auto-end empty meeting:", err);
        }
    }, EMPTY_ROOM_TIMEOUT_MS);

    emptyRoomTimers.set(key, timer);
};

const markMeetingLive = async (code) => {
    if (!code) return;
    const key = code.toLowerCase();
    cancelEmptyRoomTimer(key);
    try {
        const meeting = await Meeting.findOne({ code: key });
        if (!meeting || meeting.status === "ended") return;
        const updates = { status: "live", emptySince: null };
        if (!meeting.startedAt) {
            updates.startedAt = new Date();
        }
        await Meeting.updateOne({ _id: meeting._id }, { $set: updates });
    } catch (err) {
        console.error("Failed to mark meeting live:", err);
    }
};

// Task 6.4 — Assign a sequential unique display name in the room (e.g. "Satyam", "Satyam (2)").
const assignUniqueRoomName = (roomParticipants, baseName, isGuest) => {
    const existingLower = new Set(
        Object.values(roomParticipants || {}).map((name) => String(name).trim().toLowerCase())
    );
    const format = (num) => {
        const numbered = num === 1 ? baseName : `${baseName} (${num})`;
        return isGuest ? `${numbered} (Guest)` : numbered;
    };
    let n = 1;
    while (existingLower.has(format(n).toLowerCase())) {
        n += 1;
    }
    return format(n);
};

// Task 6.3 — Cleanly remove a socket from its current meeting (and record attendance leave).
const leaveCurrentMeeting = (socketId, defaultReason = "left") => {
    const attendanceInfo = socketAttendance[socketId];
    const leaveReason = socketLeaveReason[socketId] || defaultReason;
    // A dropped connection (refresh, network blip) keeps the waiting person's queue place.
    removeFromWaitingRoom(socketId, { remember: leaveReason === "connection lost" });

    delete socketAttendance[socketId];
    delete socketLeaveReason[socketId];

    if (attendanceInfo) {
        recordLeave({
            meetingId: attendanceInfo.meetingId,
            participantKey: attendanceInfo.participantKey,
            leaveReason,
        }).catch((err) => console.error("Failed to record leave attendance:", err));
    }

    const roomCode = socketRoom[socketId];
    delete socketRoom[socketId];
    const identity = socketIdentity[socketId];
    delete socketIdentity[socketId];

    // Task 6.5 — On unexpected drop, grant a 30-second reconnect grace window.
    if (roomCode && identity?.participantKey && leaveReason === "connection lost") {
        const graceKey = `${roomCode}:${identity.participantKey}`;
        reconnectGrace.set(graceKey, {
            expiresAt: Date.now() + RECONNECT_GRACE_MS,
            userId: identity.userId,
            guest: identity.guest,
            displayName: identity.displayName,
        });
        setTimeout(() => {
            const current = reconnectGrace.get(graceKey);
            if (current && current.expiresAt <= Date.now()) {
                reconnectGrace.delete(graceKey);
            }
        }, RECONNECT_GRACE_MS + 1000);
    }

    if (!roomCode || !connections[roomCode]) return;

    const index = connections[roomCode].indexOf(socketId);
    if (index !== -1) {
        connections[roomCode].splice(index, 1);
    }

    // Task 7.7 — Start the 60s handover countdown once the host's last device is gone.
    if (identity?.userId && !isUserPresent(roomCode, identity.userId)) {
        const cachedHostId = meetingCache.get(roomCode)?.hostId;
        if (cachedHostId ? cachedHostId === String(identity.userId) : !hostAbsenceTimers.has(roomCode)) {
            scheduleHostHandover(roomCode);
        }
    }

    for (const peerId of connections[roomCode]) {
        ioInstance?.to(peerId).emit("user-left", socketId);
    }

    if (participants[roomCode]) {
        delete participants[roomCode][socketId];
    }
    if (participantRoles[roomCode]) {
        delete participantRoles[roomCode][socketId];
    }
    if (participantMediaStatus[roomCode]) {
        delete participantMediaStatus[roomCode][socketId];
    }
    if (participantAvatars[roomCode]) {
        delete participantAvatars[roomCode][socketId];
    }

    // Task 18.3 — Only a dropped connection keeps its hand for 30s; leaving or being removed clears it for good.
    if (leaveReason === "connection lost") {
        rememberDroppedHand(roomCode, socketId, identity?.participantKey);
    }

    // Task P.2 — Clear departed socket from live room state and notify remaining peers.
    const roomStateCleanup = clearSocketFromRoomState(roomCode, socketId);
    if (roomStateCleanup.changed && connections[roomCode]?.length > 0) {
        for (const peerId of connections[roomCode]) {
            ioInstance?.to(peerId).emit("room-state", roomStateCleanup.snapshot);
        }
    }
    // Task 24.9 — Text boxes they had placed but not written in yet.
    if (roomStateCleanup.emptyTextIds?.length > 0) {
        for (const peerId of connections[roomCode]) {
            ioInstance?.to(peerId).emit("strokes-changed", { ids: roomStateCleanup.emptyTextIds });
        }
    }

    broadcastWaitingHostPresence(roomCode);
    schedulePollResults(roomCode);

    if (connections[roomCode].length === 0) {
        delete connections[roomCode];
        delete participants[roomCode];
        delete participantRoles[roomCode];
        delete participantMediaStatus[roomCode];
        delete participantAvatars[roomCode];
        if (getActiveParticipantCount(roomCode) === 0) {
            scheduleEmptyRoomEnd(roomCode);
        }
    }
};

const broadcastMeetingEnded = (code) => {
    if (!code) return;
    const key = code.toLowerCase();
    cancelEmptyRoomTimer(key);
    for (const [roomKey, sockets] of Object.entries(connections)) {
        if (extractCodeFromRoomKey(roomKey) === key) {
            for (const socketId of sockets) {
                socketLeaveReason[socketId] = "meeting ended";
                delete socketRoom[socketId];
                ioInstance?.to(socketId).emit("meeting-ended", { code: key });
            }
            delete connections[roomKey];
            delete participants[roomKey];
            delete participantRoles[roomKey];
            delete participantMediaStatus[roomKey];
            delete participantAvatars[roomKey];
            clearRoomState(roomKey);
        }
    }
    clearRoomState(key);
    const waiting = waitingRoomSockets.get(key);
    if (waiting) {
        for (const [socketId, entry] of waiting.entries()) {
            clearWaitingTimer(entry);
            ioInstance?.to(socketId).emit("meeting-ended", { code: key });
        }
        waitingRoomSockets.delete(key);
    }
    for (const memKey of waitingPlaceMemory.keys()) {
        if (memKey.startsWith(`${key}:`)) waitingPlaceMemory.delete(memKey);
    }
    admittedParticipants.delete(key);
    cancelHostAbsenceTimer(key);
    hostHandoverPending.delete(key);
};

const connectToSocket = (server) => {
   const io = new Server(server, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"],
            allowedHeaders: ["*"],
            credentials: true
        }
    });
   ioInstance = io;

    io.on("connection", (socket) => {
        console.log("SOMETHING CONNECTED")

        socket.on("join-call", async (path, username, accessToken, guestPass, password, isReconnect = false, ack) => {
            const callback = typeof isReconnect === "function" ? isReconnect : ack;
            const reconnectFlag = typeof isReconnect === "boolean" ? isReconnect : false;

            const reject = (code, message, extra = {}) => {
                safeAck(callback, { ok: false, code, message, ...extra });
                io.to(socket.id).emit("join-rejected", { code, message, ...extra });
                socket.disconnect(true);
            };

            if (!checkSocketRateLimit(socket.id, "join-call", { max: 6, windowMs: 10000 })) {
                return reject("RATE_LIMITED", "Too many join attempts. Please wait a moment.");
            }

            const joinCode = extractCodeFromRoomKey(path);

            // Identify participantKey upfront so we can look up 30s reconnect grace & prior admission.
            let candidateKey = null;
            if (accessToken) {
                try {
                    const p = verifyAccessToken(accessToken);
                    if (p?.sub) candidateKey = `user:${String(p.sub)}`;
                } catch {
                    // Ignored; runOrderedJoinChecks handles invalid tokens.
                }
            } else if (guestPass) {
                try {
                    const decoded = jwt.decode(guestPass);
                    if (decoded?.typ === "guest" && decoded?.mc === joinCode && decoded?.gid) {
                        candidateKey = `guest:${decoded.gid}`;
                    }
                } catch {
                    // Ignored.
                }
            }

            const reconnectGraceEntry = reconnectFlag
                ? consumeReconnectGrace(joinCode, candidateKey)
                : null;
            const wasAdmitted = hasBeenAdmitted(joinCode, candidateKey);

            const rawPassword =
                password && typeof password === "object" ? password.password || "" : password || "";
            const invitePasscode =
                password && typeof password === "object" ? password.invitePasscode || "" : "";
            // Task 18.3 — The socket this person had before reconnecting, used to carry their raised hand over.
            const previousSocketId =
                reconnectFlag && typeof password?.previousSocketId === "string" ? password.previousSocketId : null;

            let check;
            try {
                check = await runOrderedJoinChecks({
                    code: joinCode,
                    accessToken,
                    guestPass,
                    password: rawPassword,
                    invitePasscode,
                    reconnectGraceEntry,
                    wasAdmitted,
                });
            } catch (err) {
                console.error("Ordered join check failed:", err);
                return reject("ERROR", "Something went wrong. Please try again shortly.");
            }

            if (!check.ok) {
                return reject(
                    check.code,
                    check.message,
                    check.retryAfterMs ? { retryAfterMs: check.retryAfterMs } : {}
                );
            }

            if (!socket.connected) return;

            // Task 6.3 — A socket can only be in one meeting at a time; leave any previous meeting cleanly.
            if (socketRoom[socket.id] && socketRoom[socket.id] !== joinCode) {
                leaveCurrentMeeting(socket.id, "left");
            }
            removeFromWaitingRoom(socket.id);

            const { userId, guest } = check;
            if (userId) socketUserIds[socket.id] = userId;
            const displayName = guest
                ? guest.displayName
                : String(username || "").trim() || "Participant";

            // (6) Waiting room: hold participant until admitted (Feature 8).
            if (check.status === "waiting") {
                const waitingKey = getParticipantKey(userId, guest);
                if (waitingKey) {
                    const cooldownKey = `${joinCode}:${waitingKey}`;
                    const cooldown = deniedWaitingCooldowns.get(cooldownKey);
                    if (cooldown && cooldown.expiresAt > Date.now()) {
                        const retryAfterMs = cooldown.expiresAt - Date.now();
                        const payload = {
                            code: "WAITING_ROOM_DENIED",
                            message: "The host didn't let you in",
                            customMessage: cooldown.customMessage || "",
                            retryAfterMs,
                        };
                        safeAck(callback, { ok: false, ...payload });
                        io.to(socket.id).emit("join-rejected", payload);
                        socket.disconnect(true);
                        return;
                    }
                    deniedWaitingCooldowns.delete(cooldownKey);
                }

                let avatar = null;
                if (userId) {
                    try {
                        const userDoc = await User.findById(userId).select("avatar").lean();
                        avatar = userDoc?.avatar || null;
                    } catch {
                        // Non-critical; initials fallback is shown on the client.
                    }
                }
                if (!socket.connected) return;

                // Task 8.7 — A refresh within the memory window keeps the original queue place and deadline.
                const remembered = consumeWaitingPlace(joinCode, waitingKey);
                const joinedAt = remembered ? remembered.joinedAt : Date.now();
                const remainingMs = joinedAt + WAITING_EXPIRY_MS - Date.now();
                if (remainingMs <= 0) {
                    io.to(socket.id).emit("waiting-room-expired", {
                        code: joinCode,
                        message: WAITING_EXPIRED_MESSAGE,
                    });
                    safeAck(callback, { ok: false, code: "WAITING_ROOM_EXPIRED", message: WAITING_EXPIRED_MESSAGE });
                    return;
                }

                if (!waitingRoomSockets.has(joinCode)) {
                    waitingRoomSockets.set(joinCode, new Map());
                }
                const waitingEntry = {
                    socketId: socket.id,
                    path: joinCode,
                    displayName,
                    avatar,
                    userId,
                    guest,
                    joinedAt,
                    expiryTimer: null,
                };
                waitingEntry.expiryTimer = setTimeout(
                    () => expireWaitingEntry(joinCode, socket.id, waitingEntry),
                    remainingMs
                );
                waitingRoomSockets.get(joinCode).set(socket.id, waitingEntry);
                const waitingPayload = getWaitingStatusPayload(joinCode);
                io.to(socket.id).emit("waiting-room", waitingPayload);
                safeAck(callback, { ok: true, status: "waiting", ...waitingPayload });
                broadcastWaitingListToPrivileged(joinCode, {
                    arrival: remembered
                        ? null
                        : {
                            socketId: waitingEntry.socketId,
                            displayName: waitingEntry.displayName,
                            avatar: waitingEntry.avatar,
                            isGuest: Boolean(waitingEntry.guest),
                            joinedAt: waitingEntry.joinedAt,
                        },
                });
                return;
            }

            // Task 7.7 — The original creator regains host on return (unless hosting was handed over manually).
            let restoredFrom = null;
            if (userId && check.role !== ROLES.HOST) {
                try {
                    restoredFrom = await restoreCreatorAsHost(joinCode, userId);
                } catch (err) {
                    console.error("Failed to restore creator as host:", err);
                }
                if (restoredFrom) check.role = ROLES.HOST;
                if (!socket.connected) return;
            }

            console.log(`${guest ? "Guest" : "User"} ${displayName} joining call ${joinCode}`);

            // Task 6.3 — Key rooms strictly by meeting code for complete isolation.
            const roomKey = joinCode;
            socketRoom[socket.id] = roomKey;
            const participantKey = getParticipantKey(userId, guest);
            if (participantKey) {
                if (!admittedParticipants.has(roomKey)) {
                    admittedParticipants.set(roomKey, new Set());
                }
                admittedParticipants.get(roomKey).add(participantKey);
                socketIdentity[socket.id] = { participantKey, userId, guest, displayName };
            }

            if (connections[roomKey] === undefined) {
                connections[roomKey] = []
            }
            if (!connections[roomKey].includes(socket.id)) {
                connections[roomKey].push(socket.id)
            }

            // Task 5.5 — Mark meeting live and cancel any pending 5-minute empty timer.
            markMeetingLive(joinCode);
            // Task 21.1 — Settings may have changed since this person opened the pre-join or waiting screen.
            loadMeetingIntoCache(joinCode)
                .then((entry) => {
                    if (entry) io.to(socket.id).emit("meeting-settings", { settings: entry.settings });
                })
                .catch((err) => console.error("Failed to load meeting settings:", err));
            // Task 5.7 — Record join (or merge reconnect within 30s).
            recordJoin({
                code: joinCode,
                userId,
                guestId: guest?.guestId || null,
                displayName,
            })
                .then((record) => {
                    if (record) socketAttendance[socket.id] = record;
                })
                .catch((err) => console.error("Failed to record join attendance:", err));

            // Store participant name; guests are labelled by the server and duplicates get "(2)", "(3)", ...
            if (participants[roomKey] === undefined) {
                participants[roomKey] = {}
            }
            const assignedName = assignUniqueRoomName(participants[roomKey], displayName, Boolean(guest));
            participants[roomKey][socket.id] = assignedName;

            // Task 7.1 — Role comes from the meeting record, so co-host status survives reconnects.
            if (participantRoles[roomKey] === undefined) {
                participantRoles[roomKey] = {};
            }
            participantRoles[roomKey][socket.id] = check.role;

            if (!participantMediaStatus[roomKey]) {
                participantMediaStatus[roomKey] = {};
            }
            participantMediaStatus[roomKey][socket.id] = {
                micOn: false,
                cameraOn: false,
                screenSharing: false,
                screenStreamId: null,
            };

            if (!participantAvatars[roomKey]) {
                participantAvatars[roomKey] = {};
            }
            let avatarUrl = null;
            if (userId) {
                try {
                    const userDoc = await User.findById(userId).select("avatar").lean();
                    avatarUrl = userDoc?.avatar || null;
                } catch {
                    avatarUrl = null;
                }
            }
            // They may have left, or the meeting may have ended, during that lookup. The room can already be gone.
            if (socketRoom[socket.id] !== roomKey) return;
            participantAvatars[roomKey][socket.id] = avatarUrl;

            timeOnline[socket.id] = new Date();

            const selfInfo = {
                socketId: socket.id,
                displayName: assignedName,
                role: check.role,
                isGuest: Boolean(guest),
            };
            io.to(socket.id).emit("self-info", selfInfo);
            safeAck(callback, { ok: true, status: "admitted", ...selfInfo });

            // Send participant info only to users in this meeting.
            for (let a = 0; a < connections[roomKey].length; a++) {
                io.to(connections[roomKey][a]).emit(
                    "user-joined",
                    socket.id,
                    connections[roomKey],
                    participants[roomKey],
                    participantRoles[roomKey],
                    getGuestFlags(roomKey),
                    participantMediaStatus[roomKey],
                    participantAvatars[roomKey]
                );
            }

            // Task 13.8 — Send the latest 200 chat messages to late joiners / reconnecting users.
            if (Array.isArray(messages[roomKey]) && messages[roomKey].length > 0) {
                io.to(socket.id).emit("chat-history", messages[roomKey].slice(-MAX_CHAT_HISTORY));
            }

            // Task P.2 — Send the live room state snapshot on join and on reconnect.
            // Task 18.3 — If they reconnected with a hand up, put it back and tell everyone.
            const restoredHandSnapshot = previousSocketId && socketRoom[socket.id] === roomKey
                ? restoreHand(roomKey, {
                    fromSocketId: previousSocketId,
                    toSocketId: socket.id,
                    participantKey,
                    oldSocketIsTheirs:
                        socketRoom[previousSocketId] === roomKey &&
                        socketIdentity[previousSocketId]?.participantKey === participantKey,
                })
                : null;
            if (restoredHandSnapshot) {
                for (const peerId of connections[roomKey] || []) {
                    io.to(peerId).emit("room-state", restoredHandSnapshot);
                }
            } else {
                io.to(socket.id).emit("room-state", getRoomStateSnapshot(roomKey));
            }
            sendOwnVote(roomKey, socket.id);
            scheduleQuestions(roomKey);

            if (check.role === ROLES.HOST) {
                cancelHostAbsenceTimer(roomKey);
                hostHandoverPending.delete(roomKey);
            }
            if (isPrivilegedRole(check.role)) {
                broadcastWaitingHostPresence(roomKey);
                sendWaitingListToSocket(socket.id, roomKey);
                sendPolls(roomKey, [socket.id]);
            }
            if (restoredFrom) {
                broadcastRoleChange(roomKey, {
                    socketId: socket.id,
                    role: ROLES.HOST,
                    notice: "Welcome back. You are the host again.",
                    broadcastNotice: `${assignedName} is back and is the host again.`,
                });
                if (restoredFrom.tempHostId) {
                    for (const sid of socketsForUser(roomKey, restoredFrom.tempHostId)) {
                        broadcastRoleChange(roomKey, {
                            socketId: sid,
                            role: restoredFrom.tempHostRole,
                            notice: restoredFrom.tempHostRole === ROLES.COHOST
                                ? "You are now a co-host."
                                : "You are no longer the host.",
                        });
                    }
                }
            } else if (userId && hostHandoverPending.has(roomKey)) {
                runHostHandover(roomKey).catch((err) => console.error("Host handover failed:", err));
            }

            if (messages[roomKey] !== undefined) {
                for (let a = 0; a < messages[roomKey].length; ++a) {
                    io.to(socket.id).emit("chat-message", messages[roomKey][a]['data'],
                        messages[roomKey][a]['sender'], messages[roomKey][a]['socket-id-sender'])
                }
            }
        })

        // Task 6.3 — Only forward WebRTC signals between peers in the exact same meeting.
        socket.on("signal", (toId, message) => {
            const senderRoom = socketRoom[socket.id];
            if (!senderRoom || socketRoom[toId] !== senderRoom) return;
            if (!checkSocketRateLimit(socket.id, "signal", { max: 60, windowMs: 5000 })) return;
            io.to(toId).emit("signal", socket.id, message);
        })

        socket.on("chat-message", (data, clientSender, maybeAckOrClientId, maybeAck) => {
            const clientMsgId = typeof maybeAckOrClientId === "string" ? maybeAckOrClientId : null;
            const ack = typeof maybeAckOrClientId === "function" ? maybeAckOrClientId : maybeAck;

            const matchingRoom = socketRoom[socket.id];
            if (!matchingRoom || !connections[matchingRoom]) {
                return safeAck(ack, { ok: false, code: "NOT_IN_MEETING", message: "You are not connected to this meeting." });
            }

            const chatCheck = checkParticipantRightForSocket(socket.id, matchingRoom, PARTICIPANT_RIGHTS.CHAT);
            if (!chatCheck.allowed) {
                io.to(socket.id).emit("chat-blocked", chatCheck.message);
                return safeAck(ack, { ok: false, code: "CHAT_DISABLED", message: chatCheck.message });
            }

            const text = typeof data === "string" ? data.trim() : "";
            if (!text) {
                return safeAck(ack, { ok: false, code: "EMPTY_MESSAGE", message: "Message cannot be empty." });
            }
            if (text.length > 1000) {
                return safeAck(ack, { ok: false, code: "MESSAGE_TOO_LONG", message: "Message must be at most 1,000 characters." });
            }

            // Task 13.8 — Deduplicate retry attempts so a retried message is sent at most once.
            if (clientMsgId) {
                let seen = seenChatMessageIds.get(matchingRoom);
                if (!seen) {
                    seen = new Set();
                    seenChatMessageIds.set(matchingRoom, seen);
                }
                if (seen.has(clientMsgId)) {
                    return safeAck(ack, { ok: true, id: clientMsgId, deduplicated: true });
                }
                seen.add(clientMsgId);
                if (seen.size > MAX_CHAT_HISTORY * 3) {
                    const first = seen.values().next().value;
                    seen.delete(first);
                }
            }

            // Task 6.6 / 13.3 — Slow down rapid chat spam without silently dropping.
            if (!checkSocketRateLimit(socket.id, "chat-message", { max: 5, windowMs: 3000 })) {
                const msg = "You're sending messages too fast. Please wait a moment.";
                io.to(socket.id).emit("chat-blocked", msg);
                return safeAck(ack, { ok: false, code: "RATE_LIMITED", message: msg });
            }

            // Task 13.5 — Authoritative sender identity from the room's participant map; never trust client-supplied sender.
            const sender = participants[matchingRoom]?.[socket.id];
            if (!sender) {
                return safeAck(ack, { ok: false, code: "NOT_IN_MEETING", message: "You are not connected to this meeting." });
            }

            if (messages[matchingRoom] === undefined) {
                messages[matchingRoom] = [];
            }

            const sentAt = Date.now();
            const msgId = clientMsgId || `${sentAt}-${Math.random().toString(36).slice(2, 8)}`;
            messages[matchingRoom].push({ id: msgId, sender, data: text, "socket-id-sender": socket.id, sentAt });
            if (messages[matchingRoom].length > MAX_CHAT_HISTORY) {
                messages[matchingRoom].splice(0, messages[matchingRoom].length - MAX_CHAT_HISTORY);
            }

            connections[matchingRoom].forEach((elem) => {
                io.to(elem).emit("chat-message", text, sender, socket.id, sentAt, msgId);
            });
            return safeAck(ack, { ok: true, id: msgId });
        })

        // Task 7.2 — Central guard for restricted socket actions (wired to Features 7.5–9).
        socket.on("host-action", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const action = typeof payload?.action === "string" ? payload.action : "";
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!Object.values(ACTIONS).includes(action)) {
                return safeAck(ack, {
                    ok: false,
                    code: "UNKNOWN_ACTION",
                    message: "Unknown action.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, action, { targetSocketId, ack })) {
                return;
            }

            return safeAck(ack, { ok: true, action });
        })

        // Task 7.5 — Host promotes a participant/guest to co-host or removes co-host status.
        socket.on("set-cohost", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;
            const makeCoHost = Boolean(payload?.makeCoHost);

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MANAGE_COHOSTS, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            if (targetSocketId === socket.id || participantRoles[roomCode]?.[targetSocketId] === ROLES.HOST) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "You cannot change the host's co-host status.",
                });
            }

            const targetIdentity = socketIdentity[targetSocketId];
            if (!targetIdentity?.userId && !targetIdentity?.guest?.guestId) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant could not be identified.",
                });
            }

            const isTargetGuest = Boolean(!targetIdentity.userId && targetIdentity.guest?.guestId);
            const targetIdStr = isTargetGuest
                ? String(targetIdentity.guest.guestId)
                : String(targetIdentity.userId);
            const field = isTargetGuest ? "coHostGuestIds" : "coHostIds";

            try {
                const updateOp = makeCoHost
                    ? { $addToSet: { [field]: targetIdStr } }
                    : { $pull: { [field]: targetIdStr } };
                await Meeting.updateOne({ code: roomCode }, updateOp);

                // Keep in-memory cache synced for immediate permission checks.
                const cached = meetingCache.get(roomCode);
                if (cached) {
                    const list = cached[field] || [];
                    cached[field] = makeCoHost
                        ? Array.from(new Set([...list, targetIdStr]))
                        : list.filter((id) => id !== targetIdStr);
                }

                const nextRole = makeCoHost
                    ? ROLES.COHOST
                    : isTargetGuest
                        ? ROLES.GUEST
                        : ROLES.PARTICIPANT;
                const notice = makeCoHost
                    ? "You are now a co-host."
                    : "You are no longer a co-host.";

                // Apply to all connected sockets for that same participantKey (e.g. multiple devices).
                const affectedSockets = connections[roomCode].filter(
                    (sid) => socketIdentity[sid]?.participantKey === targetIdentity.participantKey
                );
                for (const sid of affectedSockets) {
                    broadcastRoleChange(roomCode, {
                        socketId: sid,
                        role: nextRole,
                        notice,
                    });
                }

                logSocketHostAction(
                    socket.id,
                    roomCode,
                    makeCoHost ? "make-cohost" : "remove-cohost",
                    targetSocketId
                );
                return safeAck(ack, { ok: true, targetSocketId, role: nextRole });
            } catch (err) {
                console.error("Failed to update co-host status:", err);
                return safeAck(ack, {
                    ok: false,
                    code: "ERROR",
                    message: "Could not update co-host status. Please try again.",
                });
            }
        })

        // Task 7.6 — Host permanently hands hosting to a registered participant.
        socket.on("transfer-host", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.TRANSFER_HOST, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            const actorIdentity = socketIdentity[socket.id];
            const targetIdentity = socketIdentity[targetSocketId];
            const actorUserId = actorIdentity?.userId ? String(actorIdentity.userId) : null;
            const targetUserId = targetIdentity?.userId ? String(targetIdentity.userId) : null;

            if (!targetUserId) {
                return safeAck(ack, {
                    ok: false,
                    code: "GUEST_CANNOT_BE_HOST",
                    message: "Guests cannot become host.",
                });
            }
            if (!actorUserId || targetUserId === actorUserId) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "Choose another registered participant to become host.",
                });
            }

            try {
                const meeting = await Meeting.findOne({ code: roomCode })
                    .select("hostId creatorId coHostIds hostPreviousRole hostManuallyTransferred");
                if (!meeting || String(meeting.hostId) !== actorUserId) {
                    const denial = { ok: false, code: "FORBIDDEN", message: PERMISSION_DENIED_MESSAGE };
                    io.to(socket.id).emit("permission-denied", denial);
                    return safeAck(ack, denial);
                }

                const actorIsCreator = meeting.creatorId && String(meeting.creatorId) === actorUserId;
                const actorNextRole = actorIsCreator
                    ? ROLES.COHOST
                    : meeting.hostPreviousRole || ROLES.PARTICIPANT;
                const targetWasCoHost = (meeting.coHostIds || []).some((id) => String(id) === targetUserId);
                const targetIsCreator = meeting.creatorId && String(meeting.creatorId) === targetUserId;

                const nextCoHostIds = (meeting.coHostIds || [])
                    .map(String)
                    .filter((id) => id !== targetUserId && id !== actorUserId);
                if (actorNextRole === ROLES.COHOST) nextCoHostIds.push(actorUserId);

                // Conditional on the actor still being host, so two racing transfers can't both apply.
                const result = await Meeting.updateOne(
                    { _id: meeting._id, hostId: meeting.hostId },
                    {
                        $set: {
                            hostId: targetUserId,
                            coHostIds: nextCoHostIds,
                            hostPreviousRole: targetIsCreator
                                ? null
                                : targetWasCoHost ? ROLES.COHOST : ROLES.PARTICIPANT,
                            // Handing hosting back to the creator restores normal creator-return behaviour.
                            hostManuallyTransferred: !targetIsCreator,
                        },
                    }
                );
                if (result.modifiedCount === 0) {
                    return safeAck(ack, {
                        ok: false,
                        code: "ALREADY_HANDLED",
                        message: "Hosting has already changed.",
                    });
                }

                const cached = meetingCache.get(roomCode);
                if (cached) {
                    cached.hostId = targetUserId;
                    cached.coHostIds = nextCoHostIds;
                }

                const targetName = participants[roomCode]?.[targetSocketId] || "Someone";
                for (const sid of [...connections[roomCode]]) {
                    const key = socketIdentity[sid]?.participantKey;
                    if (key === targetIdentity.participantKey) {
                        broadcastRoleChange(roomCode, {
                            socketId: sid,
                            role: ROLES.HOST,
                            notice: "You are now the host.",
                            broadcastNotice: `${targetName} is now the host.`,
                        });
                    } else if (key === actorIdentity.participantKey) {
                        broadcastRoleChange(roomCode, {
                            socketId: sid,
                            role: actorNextRole,
                            notice: actorNextRole === ROLES.COHOST
                                ? "You are now a co-host."
                                : "You are no longer the host.",
                        });
                    }
                }

                logSocketHostAction(socket.id, roomCode, "transfer-host", targetSocketId);
                return safeAck(ack, { ok: true, targetSocketId, role: actorNextRole });
            } catch (err) {
                console.error("Failed to transfer host:", err);
                return safeAck(ack, {
                    ok: false,
                    code: "ERROR",
                    message: "Could not transfer hosting. Please try again.",
                });
            }
        })

        // Task 7.3 — Self-rename gated by allowSelfRename (host & co-hosts always allowed).
        socket.on("rename-self", (rawName, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.RENAME);
            if (!rightCheck.allowed) {
                io.to(socket.id).emit("permission-denied", {
                    action: PARTICIPANT_RIGHTS.RENAME,
                    code: rightCheck.code,
                    message: rightCheck.message,
                });
                return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
            }

            const identity = socketIdentity[socket.id];
            const isGuest = Boolean(identity?.guest);
            const cleaned = typeof rawName === "string" ? rawName.trim().replace(/\s+/g, " ") : "";

            if (isGuest) {
                const validation = validateGuestName(cleaned);
                if (!validation.valid) {
                    return safeAck(ack, { ok: false, code: "INVALID_NAME", message: validation.error });
                }
            } else if (cleaned.length < 2 || cleaned.length > 30) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_NAME",
                    message: "Display name must be between 2 and 30 characters.",
                });
            }

            const otherParticipants = { ...(participants[roomCode] || {}) };
            delete otherParticipants[socket.id];
            const assignedName = assignUniqueRoomName(otherParticipants, cleaned, isGuest);
            participants[roomCode][socket.id] = assignedName;
            if (identity) identity.displayName = cleaned;

            io.to(socket.id).emit("self-info", {
                socketId: socket.id,
                displayName: assignedName,
                role: participantRoles[roomCode]?.[socket.id],
                isGuest,
            });
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("participant-info", socket.id, assignedName);
            }
            return safeAck(ack, { ok: true, displayName: assignedName });
        })

        // Task 12.1 — Broadcast live mic, camera, and screen-share status to everyone in the room.
        socket.on("media-status-update", (payload) => {
            const roomKey = socketRoom[socket.id];
            if (!roomKey || !connections[roomKey]) return;
            if (!participantMediaStatus[roomKey]) {
                participantMediaStatus[roomKey] = {};
            }
            const isSharing = Boolean(payload?.screenSharing);
            const rawStreamId = typeof payload?.screenStreamId === "string" ? payload.screenStreamId.trim() : "";
            const nextStatus = {
                micOn: Boolean(payload?.micOn),
                cameraOn: Boolean(payload?.cameraOn),
                screenSharing: isSharing,
                screenStreamId: isSharing && rawStreamId ? rawStreamId.slice(0, 128) : null,
            };
            participantMediaStatus[roomKey][socket.id] = nextStatus;
            for (const peerId of connections[roomKey]) {
                io.to(peerId).emit("media-status-updated", {
                    socketId: socket.id,
                    status: nextStatus,
                });
            }
        });

        // Task 7.3 — Server-side check for participant rights (unmute, screenShare, chat, rename).
        socket.on("check-participant-right", (right, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, right);
            if (!rightCheck.allowed) {
                io.to(socket.id).emit("permission-denied", {
                    action: right,
                    code: rightCheck.code,
                    message: rightCheck.message,
                });
                return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
            }
            return safeAck(ack, { ok: true, right });
        })

        // Task 16.3 — One active sharer at a time; first recorded by the server wins, host/co-host may take over.
        socket.on("screen-share-start", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.SCREEN_SHARE);
            if (!rightCheck.allowed) {
                io.to(socket.id).emit("permission-denied", {
                    action: PARTICIPANT_RIGHTS.SCREEN_SHARE,
                    code: rightCheck.code,
                    message: rightCheck.message,
                });
                return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
            }

            const callerRole = participantRoles[roomCode]?.[socket.id] || ROLES.PARTICIPANT;
            const callerIsPrivileged = isPrivilegedRole(callerRole);
            const currentSharer = getRoomState(roomCode).activeSharer;
            const sharerStillInRoom = Boolean(
                currentSharer?.socketId && connections[roomCode].includes(currentSharer.socketId)
            );

            if (sharerStillInRoom && currentSharer.socketId !== socket.id) {
                const sharerName =
                    participants[roomCode]?.[currentSharer.socketId] ||
                    currentSharer.displayName ||
                    "Someone";
                if (!callerIsPrivileged || !payload?.takeover) {
                    return safeAck(ack, {
                        ok: false,
                        code: "ALREADY_SHARING",
                        canTakeover: callerIsPrivileged,
                        sharerName,
                        message: `${sharerName} is already sharing.`,
                    });
                }

                // Host or co-host takeover: stop the previous sharer's share.
                io.to(currentSharer.socketId).emit("screen-share-stopped", {
                    reason: "takeover",
                    message: "Your screen share was stopped because the host started sharing.",
                });
                if (participantMediaStatus[roomCode]?.[currentSharer.socketId]) {
                    const nextPrevStatus = {
                        ...participantMediaStatus[roomCode][currentSharer.socketId],
                        screenSharing: false,
                        screenStreamId: null,
                    };
                    participantMediaStatus[roomCode][currentSharer.socketId] = nextPrevStatus;
                    for (const peerId of connections[roomCode]) {
                        io.to(peerId).emit("media-status-updated", {
                            socketId: currentSharer.socketId,
                            status: nextPrevStatus,
                        });
                    }
                }
            }

            const rawStreamId = typeof payload?.streamId === "string" ? payload.streamId.trim() : "";
            const displayName = participants[roomCode]?.[socket.id] || "Someone";
            const snapshot = updateRoomState(roomCode, {
                activeSharer: {
                    socketId: socket.id,
                    displayName,
                    streamId: rawStreamId ? rawStreamId.slice(0, 128) : null,
                    hasAudio: Boolean(payload?.hasAudio),
                },
            });
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("room-state", snapshot);
            }
            return safeAck(ack, { ok: true, activeSharer: snapshot.activeSharer });
        });

        socket.on("screen-share-stop", (ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, { ok: true });
            }
            if (getRoomState(roomCode).activeSharer?.socketId === socket.id) {
                const snapshot = updateRoomState(roomCode, { activeSharer: null });
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("room-state", snapshot);
                }
            }
            return safeAck(ack, { ok: true });
        });

        // Task 16.6 — Host or co-host stops another participant's screen share (co-hosts cannot stop the host).
        socket.on("stop-screen-share", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.STOP_SCREEN_SHARE, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            if (targetSocketId === socket.id) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "Use Stop sharing to end your own screen share.",
                });
            }

            const isTargetSharing =
                getRoomState(roomCode).activeSharer?.socketId === targetSocketId ||
                Boolean(participantMediaStatus[roomCode]?.[targetSocketId]?.screenSharing);
            if (!isTargetSharing) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_SHARING",
                    message: "That participant is not sharing their screen.",
                });
            }

            const snapshot =
                getRoomState(roomCode).activeSharer?.socketId === targetSocketId
                    ? updateRoomState(roomCode, { activeSharer: null })
                    : null;

            if (participantMediaStatus[roomCode]?.[targetSocketId]) {
                participantMediaStatus[roomCode][targetSocketId] = {
                    ...participantMediaStatus[roomCode][targetSocketId],
                    screenSharing: false,
                    screenStreamId: null,
                };
            }

            io.to(targetSocketId).emit("screen-share-stopped", {
                reason: "host-stopped",
                message: "The host stopped your screen share.",
                byRole: participantRoles[roomCode]?.[socket.id] || null,
            });

            for (const peerId of connections[roomCode]) {
                if (participantMediaStatus[roomCode]?.[targetSocketId]) {
                    io.to(peerId).emit("media-status-updated", {
                        socketId: targetSocketId,
                        status: participantMediaStatus[roomCode][targetSocketId],
                    });
                }
                if (snapshot) {
                    io.to(peerId).emit("room-state", snapshot);
                }
            }

            logSocketHostAction(socket.id, roomCode, "stop-screen-share", targetSocketId);
            return safeAck(ack, { ok: true, targetSocketId });
        });

        // Task 17.7 — Host or co-host spotlights a participant for everyone (or clears spotlight with null).
        socket.on("set-spotlight", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" && payload.targetSocketId
                ? payload.targetSocketId
                : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.SPOTLIGHT_PARTICIPANT, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId) {
                const prevId = getRoomState(roomCode).spotlight?.socketId || null;
                const snapshot = updateRoomState(roomCode, { spotlight: null });
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("room-state", snapshot);
                }
                logSocketHostAction(socket.id, roomCode, "remove-spotlight", prevId);
                return safeAck(ack, { ok: true, spotlight: null });
            }

            if (!connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            const snapshot = updateRoomState(roomCode, {
                spotlight: {
                    socketId: targetSocketId,
                    displayName: participants[roomCode]?.[targetSocketId] || "",
                    setBy: socket.id,
                    setAt: Date.now(),
                },
            });
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("room-state", snapshot);
            }
            logSocketHostAction(socket.id, roomCode, "spotlight", targetSocketId);
            return safeAck(ack, { ok: true, spotlight: snapshot.spotlight });
        });

        // Tasks 22.1 & 22.2 — Host or co-host controls the meeting's one countdown. The rules are in meetingTimer.js.
        const changeTimer = (ack, action, change) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MANAGE_TIMER, { ack })) return;

            const { timer, details = null, error } = change(getRoomState(roomCode).timer);
            if (error) return safeAck(ack, { ok: false, ...error });
            // Undefined means it was already in that state.
            if (timer !== undefined) {
                const snapshot = updateRoomState(roomCode, { timer });
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("room-state", snapshot);
                }
                logSocketHostAction(socket.id, roomCode, action, null, details);
            }
            return safeAck(ack, { ok: true });
        };

        socket.on("start-timer", (payload, ack) =>
            changeTimer(ack, "start-timer", (timer) => startTimer(timer, payload || {}))
        );
        socket.on("pause-timer", (payload, ack) =>
            changeTimer(ack, "pause-timer", (timer) => pauseTimer(timer, payload || {}))
        );
        socket.on("resume-timer", (payload, ack) =>
            changeTimer(ack, "resume-timer", (timer) => resumeTimer(timer, payload || {}))
        );
        socket.on("add-timer-minute", (payload, ack) =>
            changeTimer(ack, "add-timer-minute", (timer) => addMinute(timer, payload || {}))
        );
        socket.on("reset-timer", (payload, ack) =>
            changeTimer(ack, "reset-timer", (timer) => resetTimer(timer, payload || {}))
        );

        // Task 23.1 — The current notes, or just the changes this person missed. Asked for on every join and reconnect.
        socket.on("get-notes", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!checkSocketRateLimit(socket.id, "get-notes", { max: 10, windowMs: 10000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "Too many requests. Please wait a moment.",
                });
            }
            return safeAck(ack, { ok: true, ...catchUpNotes(getRoomNotes(roomCode), payload || {}) });
        });

        // Task 23.1 — One edit to the shared notes. The sender gets it back like everyone else, which confirms it.
        socket.on("edit-notes", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.EDIT_NOTES);
            if (!rightCheck.allowed) {
                return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
            }
            // Well above normal typing, which sends at most about 6 a second.
            if (!checkSocketRateLimit(socket.id, "edit-notes", { max: 60, windowMs: 5000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "You're editing too fast. Please wait a moment.",
                });
            }

            const { applied, error } = editNotes(getRoomNotes(roomCode), payload || {});
            if (error) return safeAck(ack, { ok: false, ...error });
            if (applied) {
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("notes-changed", applied);
                }
            }
            return safeAck(ack, { ok: true });
        });

        // Task 23.2 — One change to the agenda. The rules are in agenda.js. Host and co-hosts manage the items;
        // `anyone` marks what participants may do too, while notes editing is open to them.
        const changeAgenda = (payload, ack, action, change, { anyone = false } = {}) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (anyone) {
                const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.TICK_AGENDA);
                if (!rightCheck.allowed) {
                    return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
                }
            } else if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MANAGE_AGENDA, { ack })) {
                return;
            }
            if (!checkSocketRateLimit(socket.id, "change-agenda", { max: 30, windowMs: 10000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "You're changing the agenda too fast. Please wait a moment.",
                });
            }

            const { agenda, error } = change(getRoomState(roomCode).agenda, payload || {});
            if (error) return safeAck(ack, { ok: false, ...error });
            // Undefined means there was nothing to change.
            if (agenda) {
                const snapshot = updateRoomState(roomCode, { agenda });
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("room-state", snapshot);
                }
                if (!anyone) logSocketHostAction(socket.id, roomCode, action);
            }
            return safeAck(ack, { ok: true });
        };

        socket.on("add-agenda-item", (payload, ack) => changeAgenda(payload, ack, "add-agenda-item", addAgendaItem));
        socket.on("edit-agenda-item", (payload, ack) => changeAgenda(payload, ack, "edit-agenda-item", editAgendaItem));
        socket.on("move-agenda-item", (payload, ack) => changeAgenda(payload, ack, "move-agenda-item", moveAgendaItem));
        socket.on("remove-agenda-item", (payload, ack) =>
            changeAgenda(payload, ack, "remove-agenda-item", removeAgendaItem)
        );
        socket.on("tick-agenda-item", (payload, ack) =>
            changeAgenda(payload, ack, "tick-agenda-item", tickAgendaItem, { anyone: true })
        );

        // Task 24.1 — Every stroke on the whiteboard so far. Asked for on every join and reconnect.
        socket.on("get-whiteboard", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!checkSocketRateLimit(socket.id, "get-whiteboard", { max: 10, windowMs: 10000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "Too many requests. Please wait a moment.",
                });
            }
            return safeAck(ack, { ok: true, ...getWhiteboardForClient(getRoomWhiteboard(roomCode)) });
        });

        // Task 24.1 / 24.2 / 24.7 — One change to the whiteboard by someone who may draw. The sender gets the answer, so only
        // the others are sent the news.
        const changeWhiteboard = (payload, ack, { limitKey, max, tooFast, change, event = "strokes-changed", always = false }) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.DRAW);
            if (!rightCheck.allowed && !always) {
                return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
            }
            if (!checkSocketRateLimit(socket.id, limitKey, { max, windowMs: 5000 })) {
                return safeAck(ack, { ok: false, code: "RATE_LIMITED", message: tooFast });
            }

            // The same after a reconnect, so people can still undo what they drew before it.
            const ownerKey = socketIdentity[socket.id]?.participantKey || socket.id;
            const editor = { socketId: socket.id, name: participants[roomCode]?.[socket.id] || "Someone" };
            const { error, news, answer } = change(getRoomWhiteboard(roomCode), payload || {}, ownerKey, editor);
            if (error) return safeAck(ack, { ok: false, ...error });
            if (news) {
                // `by` is only for showing who draws where; it isn't kept.
                for (const peerId of connections[roomCode]) {
                    if (peerId !== socket.id) io.to(peerId).emit(event, { ...news, by: socket.id });
                }
            }
            return safeAck(ack, { ok: true, ...answer });
        };

        socket.on("draw-stroke", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "draw-stroke",
                max: 50, // quick handwriting is about 5 strokes a second
                tooFast: "You're drawing too fast. Please wait a moment.",
                change: addStroke,
                event: "stroke-drawn",
            })
        );
        socket.on("erase-strokes", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "erase-strokes",
                max: 120, // sent at most every 60 ms while erasing
                tooFast: "You're erasing too fast. Please wait a moment.",
                change: eraseStrokes,
            })
        );
        // Erases only parts of pen lines.
        socket.on("cut-strokes", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "cut-strokes",
                max: 120, // sent at most every 60 ms while erasing
                tooFast: "You're erasing too fast. Please wait a moment.",
                change: cutStrokes,
            })
        );
        socket.on("change-strokes", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "change-strokes",
                max: 60, // about 7 a second while an arrow key is held down
                tooFast: "You're moving things too fast. Please wait a moment.",
                change: changeStrokes,
            })
        );
        // Tasks 24.8 & 24.9 — Writing in a note or text box. Letting go of one without changing it is always allowed, so none
        // stay taken when the host turns on view-only.
        socket.on("edit-text", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "edit-text",
                max: 60, // about 4 a second while typing
                tooFast: "You're typing too fast. Please wait a moment.",
                change: editText,
                always: payload?.done === true && payload.text === undefined,
            })
        );
        socket.on("duplicate-strokes", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "duplicate-strokes",
                max: 20,
                tooFast: "You're duplicating too fast. Please wait a moment.",
                change: duplicateStrokes,
            })
        );
        socket.on("undo-stroke", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "undo-stroke",
                max: 40,
                tooFast: "You're undoing too fast. Please wait a moment.",
                change: undoChange,
            })
        );
        socket.on("redo-stroke", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "redo-stroke",
                max: 40,
                tooFast: "You're redoing too fast. Please wait a moment.",
                change: redoChange,
            })
        );

        // The colour and pattern behind the drawing, which everyone shares.
        socket.on("set-whiteboard-background", (payload, ack) =>
            changeWhiteboard(payload, ack, {
                limitKey: "set-whiteboard-background",
                max: 20,
                tooFast: "You're changing the background too fast. Please wait a moment.",
                change: setBackground,
            })
        );

        // A host or co-host opened or closed the whiteboard. The others are told, and can follow what they see of it.
        socket.on("set-whiteboard-open", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (typeof payload?.open !== "boolean") {
                return safeAck(ack, { ok: false, code: "INVALID_REQUEST", message: "Invalid request." });
            }
            if (payload.open && !isPrivilegedRole(participantRoles[roomCode]?.[socket.id])) {
                return safeAck(ack, { ok: false, code: "FORBIDDEN", message: "Only the host can do this." });
            }
            if (!checkSocketRateLimit(socket.id, "set-whiteboard-open", { max: 20, windowMs: 10000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "Too many requests. Please wait a moment.",
                });
            }
            const { changed, snapshot } = setWhiteboardOpen(roomCode, {
                socketId: socket.id,
                participantKey: socketIdentity[socket.id]?.participantKey,
                open: payload.open,
                view: payload.view,
            });
            if (changed) broadcastRoomState(roomCode, snapshot);
            // Not sent when they leave or are no longer co-host, which has its own message.
            if (changed && !snapshot.whiteboardPresenter) {
                for (const peerId of connections[roomCode]) {
                    if (peerId !== socket.id) io.to(peerId).emit("whiteboard-closed", { socketId: socket.id });
                }
            }
            return safeAck(ack, { ok: true });
        });

        // Where they moved or zoomed to. Nothing is answered; a refused one is followed by another.
        socket.on("whiteboard-view", (payload) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) return;
            if (!checkSocketRateLimit(socket.id, "whiteboard-view", { max: 100, windowMs: 5000 })) return;
            const view = setWhiteboardView(roomCode, socket.id, payload);
            if (!view) return;
            for (const peerId of connections[roomCode]) {
                if (peerId !== socket.id) io.to(peerId).emit("whiteboard-view", { socketId: socket.id, view });
            }
        });

        // Task 24.2 — Host or co-host empties the board for everyone.
        socket.on("clear-whiteboard", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.CLEAR_WHITEBOARD, { ack })) return;
            if (!checkSocketRateLimit(socket.id, "clear-whiteboard", { max: 5, windowMs: 5000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "Too many requests. Please wait a moment.",
                });
            }

            const { id } = clearWhiteboard(getRoomWhiteboard(roomCode));
            for (const peerId of connections[roomCode]) {
                if (peerId !== socket.id) io.to(peerId).emit("whiteboard-cleared", { id });
            }
            logSocketHostAction(socket.id, roomCode, "clear-whiteboard");
            return safeAck(ack, { ok: true, id });
        });

        // Task 24.1 — Shows others a line while it is being drawn. Nothing is stored, so a refused one is just dropped.
        socket.on("preview-stroke", (payload) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) return;
            // Taking a line back is always allowed, so one cut off by view-only mode disappears at once.
            const mayDraw = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.DRAW).allowed;
            if (!mayDraw && payload?.cancelled !== true) return;
            if (!checkSocketRateLimit(socket.id, "preview-stroke", { max: 120, windowMs: 5000 })) return;
            const preview = readStrokePreview(getRoomWhiteboard(roomCode), payload || {});
            if (!preview) return;
            for (const peerId of connections[roomCode]) {
                if (peerId !== socket.id) io.to(peerId).emit("stroke-preview", { ...preview, socketId: socket.id });
            }
        });

        // Task 18.1 — Anyone in the meeting (guests included) raises or lowers their own hand.
        // The client sends the state it wants, so repeated requests are harmless; at most one change per second.
        socket.on("set-hand", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (typeof payload?.raised !== "boolean") {
                return safeAck(ack, { ok: false, code: "INVALID_REQUEST", message: "Invalid request." });
            }

            const { raised } = payload;
            if (isHandRaised(roomCode, socket.id) === raised) {
                return safeAck(ack, { ok: true, raised });
            }
            if (!checkSocketRateLimit(socket.id, "set-hand", { max: 1, windowMs: 1000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "Please wait a moment before changing your hand again.",
                });
            }

            const snapshot = setHandRaised(roomCode, socket.id, raised);
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("room-state", snapshot);
            }
            return safeAck(ack, { ok: true, raised });
        });

        // Task 18.3 — Host or co-host lowers one person's hand. Already lowered counts as success, so two hosts
        // clicking at once lower it once, notify once, and neither sees an error.
        socket.on("lower-hand", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.LOWER_HANDS, { targetSocketId, ack })) {
                return;
            }
            if (!targetSocketId || !isHandRaised(roomCode, targetSocketId)) {
                return safeAck(ack, { ok: true, loweredCount: 0 });
            }

            const snapshot = setHandRaised(roomCode, targetSocketId, false);
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("room-state", snapshot);
            }
            if (targetSocketId !== socket.id) {
                io.to(targetSocketId).emit("hand-lowered", { message: "The host lowered your hand." });
            }
            logSocketHostAction(socket.id, roomCode, "lower-hand", targetSocketId);
            return safeAck(ack, { ok: true, loweredCount: 1 });
        });

        // Task 18.3 — Host or co-host lowers every raised hand at once.
        socket.on("lower-all-hands", (ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.LOWER_HANDS, { ack })) {
                return;
            }

            const { loweredIds, snapshot } = lowerAllHands(roomCode);
            if (loweredIds.length === 0) {
                return safeAck(ack, { ok: true, loweredCount: 0 });
            }
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("room-state", snapshot);
            }
            for (const loweredId of loweredIds) {
                if (loweredId !== socket.id) {
                    io.to(loweredId).emit("hand-lowered", { message: "The host lowered your hand." });
                }
            }
            logSocketHostAction(socket.id, roomCode, "lower-all-hands", null, { count: loweredIds.length });
            return safeAck(ack, { ok: true, loweredCount: loweredIds.length });
        });

        // Task 19.1 — Relay a reaction to everyone in the meeting, sender included. Anything that is not one
        // emoji, or one of the older reaction ids, is ignored. The sender is always this socket.
        socket.on("send-reaction", (payload) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) return;
            const reaction = payload?.reaction;
            if (!isAllowedReaction(reaction)) return;
            // Task 19.2 — Host switch (host & co-hosts can always react), then 10 per 5 seconds per person
            // across all their tabs and devices. Extra reactions are dropped without a message.
            if (!checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.REACT).allowed) return;
            const reactorKey = socketIdentity[socket.id]?.participantKey || socket.id;
            if (!checkSocketRateLimit(reactorKey, "send-reaction", { max: 10, windowMs: 5000 })) return;
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("reaction", { socketId: socket.id, reaction });
            }
        });

        // Task 20.1 — Shared checks for host/co-host changes to polls and questions; `change` receives the
        // meeting id. `refresh` then sends the new list, so everyone's panels always match.
        const changeAsHost = async (ack, { permission, action, refresh }, change) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!requireSocketPermission(socket.id, roomCode, permission, { ack })) return;

            try {
                const meetingId = await getMeetingId(roomCode);
                if (!meetingId) throw new Error(`Meeting ${roomCode} not found`);
                const result = await change(meetingId, roomCode);
                safeAck(ack, result);
                if (result.ok) logSocketHostAction(socket.id, roomCode, action);
                // A missing draft or closed question means this panel is out of date, so refresh it then too.
                if (result.ok || ["NOT_FOUND", "QUESTION_CLOSED"].includes(result.code)) await refresh(roomCode);
            } catch (err) {
                console.error(`Failed to ${action}:`, err);
                safeAck(ack, {
                    ok: false,
                    code: "SERVER_ERROR",
                    message: "Something went wrong. Please try again.",
                });
            }
        };

        const changePolls = (ack, action, change) =>
            changeAsHost(ack, { permission: ACTIONS.MANAGE_POLLS, action, refresh: sendPollsToPrivileged }, change);

        socket.on("save-poll", (payload, ack) =>
            changePolls(ack, "save-poll", (meetingId, roomCode) => {
                const { userId, guestId, name } = describeSocket(socket.id, roomCode);
                return savePollDraft({
                    meetingId,
                    pollId: payload?.pollId ?? null,
                    input: payload?.poll,
                    createdBy: { userId, guestId, name },
                });
            })
        );

        socket.on("delete-poll", (payload, ack) =>
            changePolls(ack, "delete-poll", (meetingId) => deletePollDraft({ meetingId, pollId: payload?.pollId }))
        );

        // Task 20.2 — Opens a draft for everyone in the meeting.
        socket.on("launch-poll", (payload, ack) =>
            changePolls(ack, "launch-poll", async (meetingId, roomCode) => {
                const result = await launchPollDraft({ meetingId, pollId: payload?.pollId });
                if (!result.ok) return result;
                // The meeting may have ended meanwhile; don't put a poll back into its cleared state.
                if (!connections[roomCode]) return { ok: true };
                const snapshot = updateRoomState(roomCode, { activePoll: result.poll });
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("room-state", snapshot);
                }
                schedulePollResults(roomCode);
                return { ok: true };
            })
        );

        // Task 20.3 — Shows the totals to everyone from now on; they keep updating as votes come in.
        socket.on("share-poll-results", (payload, ack) =>
            changePolls(ack, "share-poll-results", async (meetingId, roomCode) => {
                const result = await sharePollResults({ meetingId, pollId: payload?.pollId });
                const { activePoll } = getRoomState(roomCode);
                if (!result.ok || activePoll?.id !== payload.pollId || activePoll.resultsShared) return result;
                const snapshot = updateRoomState(roomCode, { activePoll: { ...activePoll, resultsShared: true } });
                for (const peerId of connections[roomCode] || []) {
                    io.to(peerId).emit("room-state", snapshot);
                }
                // For a finished poll, clients show their own "View results" notice instead.
                if (activePoll.status === "active") {
                    broadcastMeetingNotice(roomCode, "Poll results are now shared with everyone.");
                }
                schedulePollResults(roomCode);
                return result;
            })
        );

        // Task 20.4 — Closes voting. The finished poll stays in room state (status "ended") until the next
        // launch, so late joiners and people who refresh still see the final results if they were shared.
        socket.on("end-poll", (payload, ack) =>
            changePolls(ack, "end-poll", async (meetingId, roomCode) => {
                const result = await endPoll({ meetingId, pollId: payload?.pollId });
                if (!result.ok) return result;
                const { activePoll } = getRoomState(roomCode);
                // Another host may have launched the next poll already; leave that one on screen.
                if (!connections[roomCode] || (activePoll && activePoll.id !== result.poll.id)) return { ok: true };
                const ended = { ...(activePoll || result.poll), status: "ended" };
                const snapshot = updateRoomState(roomCode, { activePoll: ended });
                for (const peerId of connections[roomCode]) {
                    io.to(peerId).emit("room-state", snapshot);
                }
                if (!ended.resultsShared) broadcastMeetingNotice(roomCode, "The poll has ended.");
                schedulePollResults(roomCode);
                return { ok: true };
            })
        );

        // Task 20.2 — One vote per person. Who is voting comes from the identity checked when they joined,
        // so extra tabs, rejoining or a changed display name never give a second vote.
        socket.on("cast-vote", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const participantKey = socketIdentity[socket.id]?.participantKey;
            if (!roomCode || !participantKey || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!checkSocketRateLimit(socket.id, "cast-vote", { max: 10, windowMs: 10000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "Please wait a moment before changing your vote again.",
                });
            }

            try {
                const pollId = payload?.pollId;
                const result = await castPollVote({
                    meetingId: await getMeetingId(roomCode),
                    pollId,
                    participantKey,
                    name: participants[roomCode]?.[socket.id] || null,
                    optionIds: payload?.optionIds,
                });
                if (result.ok) {
                    schedulePollResults(roomCode);
                    // Keep this person's other tabs and devices in step.
                    for (const sid of connections[roomCode] || []) {
                        if (socketIdentity[sid]?.participantKey === participantKey) {
                            io.to(sid).emit("own-vote", { pollId, optionIds: result.optionIds });
                        }
                    }
                }
                return safeAck(ack, result);
            } catch (err) {
                console.error("Failed to record vote:", err);
                return safeAck(ack, {
                    ok: false,
                    code: "SERVER_ERROR",
                    message: "Something went wrong. Please try again.",
                });
            }
        });

        // Task 21.1 — Anyone in the meeting can ask a question, unless the host turned questions off.
        socket.on("ask-question", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const participantKey = socketIdentity[socket.id]?.participantKey;
            if (!roomCode || !participantKey || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            const rightCheck = checkParticipantRightForSocket(socket.id, roomCode, PARTICIPANT_RIGHTS.ASK);
            if (!rightCheck.allowed) {
                return safeAck(ack, { ok: false, code: rightCheck.code, message: rightCheck.message });
            }
            const { text, error } = validateQuestion(payload?.text);
            if (error) return safeAck(ack, { ok: false, code: "INVALID_QUESTION", message: error });
            // Stops several sent at the same moment; askQuestion also counts the saved ones.
            if (!checkSocketRateLimit(participantKey, "ask-question", QUESTION_LIMIT)) {
                return safeAck(ack, QUESTION_RATE_LIMITED);
            }

            try {
                const result = await askQuestion({
                    meetingId: await getMeetingId(roomCode),
                    participantKey,
                    name: participants[roomCode]?.[socket.id] || null,
                    text,
                    anonymous: payload?.anonymous === true,
                });
                if (result.ok) scheduleQuestions(roomCode);
                return safeAck(ack, result);
            } catch (err) {
                console.error("Failed to save question:", err);
                return safeAck(ack, {
                    ok: false,
                    code: "SERVER_ERROR",
                    message: "Something went wrong. Please try again.",
                });
            }
        });

        // Task 21.2 — One upvote per person. `upvoted` is the state they want, so repeats are harmless.
        socket.on("upvote-question", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const participantKey = socketIdentity[socket.id]?.participantKey;
            if (!roomCode || !participantKey || !connections[roomCode]?.includes(socket.id)) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }
            if (!checkSocketRateLimit(participantKey, "upvote-question", { max: 20, windowMs: 10000 })) {
                return safeAck(ack, {
                    ok: false,
                    code: "RATE_LIMITED",
                    message: "You're voting too fast. Please wait a moment.",
                });
            }

            try {
                const result = await setUpvote({
                    meetingId: await getMeetingId(roomCode),
                    questionId: payload?.questionId,
                    participantKey,
                    name: participants[roomCode]?.[socket.id] || null,
                    upvoted: payload?.upvoted === true,
                });
                // A refusal means this list may be out of date, so refresh it then too.
                scheduleQuestions(roomCode);
                return safeAck(ack, result);
            } catch (err) {
                console.error("Failed to save upvote:", err);
                return safeAck(ack, {
                    ok: false,
                    code: "SERVER_ERROR",
                    message: "Something went wrong. Please try again.",
                });
            }
        });

        // Task 21.3 — Host or co-host marks a question answered or dismissed.
        socket.on("close-question", (payload, ack) =>
            changeAsHost(
                ack,
                {
                    permission: ACTIONS.MANAGE_QUESTIONS,
                    action: payload?.status === "dismissed" ? "dismiss-question" : "answer-question",
                    refresh: scheduleQuestions,
                },
                (meetingId) =>
                    closeQuestion({ meetingId, questionId: payload?.questionId, status: payload?.status })
            )
        );

        // Task 21.3 — Host or co-host shows one open question above everyone's video, or takes it down.
        socket.on("highlight-question", (payload, ack) =>
            changeAsHost(
                ack,
                {
                    permission: ACTIONS.MANAGE_QUESTIONS,
                    action: payload?.highlighted === true ? "highlight-question" : "remove-question-highlight",
                    refresh: scheduleQuestions,
                },
                (meetingId) =>
                    setHighlight({
                        meetingId,
                        questionId: payload?.questionId,
                        highlighted: payload?.highlighted === true,
                    })
            )
        );

        socket.on("leave-waiting-room", () => {
            removeFromWaitingRoom(socket.id);
        })

        // Task 8.2 / 8.4 — Host or co-host admits a waiting person into the meeting.
        socket.on("admit-waiting", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MANAGE_WAITING_ROOM, { targetSocketId, ack })) {
                return;
            }

            const waiting = waitingRoomSockets.get(roomCode);
            const entry = targetSocketId ? waiting?.get(targetSocketId) : null;
            if (!entry) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Already handled",
                });
            }

            waiting.delete(targetSocketId);
            clearWaitingTimer(entry);
            if (waiting.size === 0) waitingRoomSockets.delete(roomCode);

            const participantKey = getParticipantKey(entry.userId, entry.guest);
            if (participantKey) {
                if (!admittedParticipants.has(roomCode)) {
                    admittedParticipants.set(roomCode, new Set());
                }
                admittedParticipants.get(roomCode).add(participantKey);
            }

            io.to(targetSocketId).emit("waiting-room-admitted", { code: roomCode });
            broadcastWaitingListToPrivileged(roomCode);
            recordHostAction({
                meetingCode: roomCode,
                action: "admit-waiting",
                actor: describeSocket(socket.id, roomCode),
                target: {
                    userId: entry.userId ? String(entry.userId) : null,
                    guestId: entry.guest?.guestId ? String(entry.guest.guestId) : null,
                    name: entry.displayName || null,
                },
            });
            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 8.4 — Host or co-host admits everyone currently in the waiting room at once.
        socket.on("admit-all-waiting", (ack) => {
            const roomCode = socketRoom[socket.id];
            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MANAGE_WAITING_ROOM, { ack })) {
                return;
            }

            const count = admitAllWaitingInRoom(roomCode);
            if (count === 0) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Already handled",
                });
            }
            logSocketHostAction(socket.id, roomCode, "admit-all-waiting", null, { count });
            return safeAck(ack, { ok: true, count });
        })

        // Task 8.3 / 8.5 — Host or co-host denies a waiting person.
        socket.on("deny-waiting", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;
            const customMessage = typeof payload?.message === "string" ? payload.message.trim().slice(0, 200) : "";

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MANAGE_WAITING_ROOM, { targetSocketId, ack })) {
                return;
            }

            const waiting = waitingRoomSockets.get(roomCode);
            const entry = targetSocketId ? waiting?.get(targetSocketId) : null;
            if (!entry) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Already handled",
                });
            }

            waiting.delete(targetSocketId);
            clearWaitingTimer(entry);
            if (waiting.size === 0) waitingRoomSockets.delete(roomCode);

            const deniedKey = getParticipantKey(entry.userId, entry.guest);
            if (deniedKey) {
                const cooldownKey = `${roomCode}:${deniedKey}`;
                deniedWaitingCooldowns.set(cooldownKey, {
                    expiresAt: Date.now() + DENY_COOLDOWN_MS,
                    customMessage,
                });
                setTimeout(() => {
                    const current = deniedWaitingCooldowns.get(cooldownKey);
                    if (current && current.expiresAt <= Date.now()) {
                        deniedWaitingCooldowns.delete(cooldownKey);
                    }
                }, DENY_COOLDOWN_MS + 1000);
            }

            io.to(targetSocketId).emit("waiting-room-denied", {
                code: roomCode,
                title: "The host didn't let you in",
                message: customMessage || "",
                retryAfterMs: DENY_COOLDOWN_MS,
            });
            broadcastWaitingListToPrivileged(roomCode);
            recordHostAction({
                meetingCode: roomCode,
                action: "deny-waiting",
                actor: describeSocket(socket.id, roomCode),
                target: {
                    userId: entry.userId ? String(entry.userId) : null,
                    guestId: entry.guest?.guestId ? String(entry.guest.guestId) : null,
                    name: entry.displayName || null,
                },
                details: customMessage ? { message: customMessage } : null,
            });
            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.1 — Host or co-host mutes a single participant immediately.
        socket.on("mute-participant", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MUTE_PARTICIPANT, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            if (targetSocketId === socket.id) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "Use your microphone button to mute yourself.",
                });
            }

            io.to(targetSocketId).emit("force-muted", {
                message: "The host muted you.",
                byRole: participantRoles[roomCode]?.[socket.id] || null,
                muteScreenShareAudio: true,
                muteAll: false,
            });
            logSocketHostAction(socket.id, roomCode, "mute-participant", targetSocketId);

            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.2 — Host or co-host invites a participant to unmute (never forces mic on).
        socket.on("ask-to-unmute", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MUTE_PARTICIPANT, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            if (targetSocketId === socket.id) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "Use your microphone button to unmute yourself.",
                });
            }

            const actorRole = participantRoles[roomCode]?.[socket.id] || null;
            const actorLabel = actorRole === ROLES.COHOST ? "A co-host" : "The host";
            io.to(targetSocketId).emit("unmute-requested", {
                fromSocketId: socket.id,
                fromName: participants[roomCode]?.[socket.id] || actorLabel,
                byRole: actorRole,
                message: `${actorLabel} would like you to unmute.`,
            });
            logSocketHostAction(socket.id, roomCode, "ask-to-unmute", targetSocketId);

            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.1 — Host or co-host mutes everyone except host & co-hosts, with optional self-unmute lock.
        socket.on("mute-all", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const disableSelfUnmute = Boolean(payload?.disableSelfUnmute);

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.MUTE_PARTICIPANT, { ack })) {
                return;
            }

            const actorRole = participantRoles[roomCode]?.[socket.id] || ROLES.HOST;
            let mutedCount = 0;

            for (const sid of [...connections[roomCode]]) {
                const role = participantRoles[roomCode]?.[sid];
                // Host and co-hosts are never muted by Mute all.
                if (isPrivilegedRole(role)) continue;
                io.to(sid).emit("force-muted", {
                    message: "The host muted you.",
                    byRole: actorRole,
                    muteScreenShareAudio: true,
                    muteAll: true,
                });
                mutedCount += 1;
            }

            if (disableSelfUnmute) {
                try {
                    const meeting = await Meeting.findOne({ code: roomCode }).select("+passwordHash");
                    if (meeting && meeting.settings?.allowSelfUnmute !== false) {
                        meeting.set("settings.allowSelfUnmute", false);
                        await meeting.save();
                        const settingsObj = meeting.settings?.toObject
                            ? meeting.settings.toObject()
                            : { ...meeting.settings, allowSelfUnmute: false };
                        const actorLabel = actorRole === ROLES.HOST ? "Host" : "Co-host";
                        broadcastMeetingSettings(roomCode, {
                            settings: settingsObj,
                            hasPassword: Boolean(meeting.passwordHash),
                            notices: [`${actorLabel} disabled participants unmuting themselves.`],
                        });
                    }
                } catch (err) {
                    console.error("Failed to disable self-unmute during mute-all:", err);
                }
            }

            logSocketHostAction(socket.id, roomCode, "mute-all", null, {
                mutedCount,
                disableSelfUnmute,
            });

            return safeAck(ack, {
                ok: true,
                mutedCount,
                allowSelfUnmute: !disableSelfUnmute,
            });
        })

        // Task 9.3 — Host or co-host turns off a participant's camera.
        socket.on("stop-video", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.STOP_VIDEO, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            if (targetSocketId === socket.id) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "Use your camera button to turn off your own video.",
                });
            }

            io.to(targetSocketId).emit("force-video-stopped", {
                message: "The host stopped your video.",
                byRole: participantRoles[roomCode]?.[socket.id] || null,
            });
            logSocketHostAction(socket.id, roomCode, "stop-video", targetSocketId);

            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.3 — Host or co-host invites a participant to start their camera (never forces camera on).
        socket.on("ask-to-start-video", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.STOP_VIDEO, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            if (targetSocketId === socket.id) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_TARGET",
                    message: "Use your camera button to turn on your own video.",
                });
            }

            const actorRole = participantRoles[roomCode]?.[socket.id] || null;
            const actorLabel = actorRole === ROLES.COHOST ? "A co-host" : "The host";
            io.to(targetSocketId).emit("start-video-requested", {
                fromSocketId: socket.id,
                fromName: participants[roomCode]?.[socket.id] || actorLabel,
                byRole: actorRole,
                message: `${actorLabel} would like you to start your video.`,
            });
            logSocketHostAction(socket.id, roomCode, "ask-to-start-video", targetSocketId);

            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.4 — Host or co-host removes a participant immediately and blocks rejoin/reconnect.
        socket.on("remove-participant", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.REMOVE_PARTICIPANT, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Participant has already left this meeting.",
                });
            }

            const targetIdentity = socketIdentity[targetSocketId];
            const targetUserId = targetIdentity?.userId ? String(targetIdentity.userId) : null;
            const targetGuestId = !targetUserId && targetIdentity?.guest?.guestId
                ? String(targetIdentity.guest.guestId)
                : null;
            const targetKey = targetIdentity?.participantKey || null;
            const lockKey = `${roomCode}:${targetKey || targetSocketId}`;
            if (pendingTargetActions.has(lockKey)) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Already handled",
                });
            }
            pendingTargetActions.add(lockKey);
            const targetSnapshot = describeSocket(targetSocketId, roomCode);

            try {
                if (targetUserId) {
                    await Meeting.updateOne(
                        { code: roomCode },
                        {
                            $addToSet: { removedUserIds: targetUserId },
                            $pull: { coHostIds: targetUserId },
                        }
                    );
                    const cached = meetingCache.get(roomCode);
                    if (cached) {
                        cached.coHostIds = (cached.coHostIds || []).filter((id) => id !== targetUserId);
                    }
                } else if (targetGuestId) {
                    await Meeting.updateOne(
                        { code: roomCode },
                        {
                            $addToSet: { removedGuestIds: targetGuestId },
                            $pull: { coHostGuestIds: targetGuestId },
                        }
                    );
                    const cached = meetingCache.get(roomCode);
                    if (cached) {
                        cached.coHostGuestIds = (cached.coHostGuestIds || []).filter((id) => id !== targetGuestId);
                    }
                }
            } catch (err) {
                console.error("Failed to record participant removal:", err);
                pendingTargetActions.delete(lockKey);
                return safeAck(ack, {
                    ok: false,
                    code: "ERROR",
                    message: "Could not remove participant. Please try again.",
                });
            }

            if (targetKey) {
                admittedParticipants.get(roomCode)?.delete(targetKey);
                const graceKey = `${roomCode}:${targetKey}`;
                const grace = reconnectGrace.get(graceKey);
                if (grace?.timer) clearTimeout(grace.timer);
                reconnectGrace.delete(graceKey);
            }

            const affectedSockets = targetKey
                ? (connections[roomCode] || []).filter((sid) => socketIdentity[sid]?.participantKey === targetKey)
                : [targetSocketId];

            for (const sid of affectedSockets) {
                socketLeaveReason[sid] = "removed";
                io.to(sid).emit("participant-removed", {
                    code: "REMOVED",
                    message: "You were removed by the host.",
                });
                leaveCurrentMeeting(sid, "removed");
                const targetSock = io.sockets.sockets.get(sid);
                if (targetSock) {
                    targetSock.disconnect(true);
                }
            }
            pendingTargetActions.delete(lockKey);
            recordHostAction({
                meetingCode: roomCode,
                action: "remove-participant",
                actor: describeSocket(socket.id, roomCode),
                target: targetSnapshot,
            });

            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.5 — Host or co-host permanently bans a participant from this meeting code.
        socket.on("ban-participant", async (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.BAN_PARTICIPANT, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Participant has already left this meeting.",
                });
            }

            const targetIdentity = socketIdentity[targetSocketId];
            const targetUserId = targetIdentity?.userId ? String(targetIdentity.userId) : null;
            const targetGuestId = !targetUserId && targetIdentity?.guest?.guestId
                ? String(targetIdentity.guest.guestId)
                : null;
            const targetKey = targetIdentity?.participantKey || null;
            const lockKey = `${roomCode}:${targetKey || targetSocketId}`;
            if (pendingTargetActions.has(lockKey)) {
                return safeAck(ack, {
                    ok: false,
                    code: "ALREADY_HANDLED",
                    message: "Already handled",
                });
            }
            pendingTargetActions.add(lockKey);
            const targetSnapshot = describeSocket(targetSocketId, roomCode);

            try {
                if (targetUserId) {
                    await Meeting.updateOne(
                        { code: roomCode },
                        {
                            $addToSet: { bannedUserIds: targetUserId },
                            $pull: { coHostIds: targetUserId },
                        }
                    );
                    const cached = meetingCache.get(roomCode);
                    if (cached) {
                        cached.coHostIds = (cached.coHostIds || []).filter((id) => id !== targetUserId);
                    }
                } else if (targetGuestId) {
                    await Meeting.updateOne(
                        { code: roomCode },
                        {
                            $addToSet: { bannedGuestIds: targetGuestId },
                            $pull: { coHostGuestIds: targetGuestId },
                        }
                    );
                    const cached = meetingCache.get(roomCode);
                    if (cached) {
                        cached.coHostGuestIds = (cached.coHostGuestIds || []).filter((id) => id !== targetGuestId);
                    }
                }
            } catch (err) {
                console.error("Failed to record participant ban:", err);
                pendingTargetActions.delete(lockKey);
                return safeAck(ack, {
                    ok: false,
                    code: "ERROR",
                    message: "Could not ban participant. Please try again.",
                });
            }

            if (targetKey) {
                admittedParticipants.get(roomCode)?.delete(targetKey);
                const graceKey = `${roomCode}:${targetKey}`;
                const grace = reconnectGrace.get(graceKey);
                if (grace?.timer) clearTimeout(grace.timer);
                reconnectGrace.delete(graceKey);
            }

            const affectedSockets = targetKey
                ? (connections[roomCode] || []).filter((sid) => socketIdentity[sid]?.participantKey === targetKey)
                : [targetSocketId];

            for (const sid of affectedSockets) {
                socketLeaveReason[sid] = "removed";
                io.to(sid).emit("participant-removed", {
                    code: "BANNED",
                    message: "You were banned from this meeting by the host.",
                });
                leaveCurrentMeeting(sid, "removed");
                const targetSock = io.sockets.sockets.get(sid);
                if (targetSock) {
                    targetSock.disconnect(true);
                }
            }
            pendingTargetActions.delete(lockKey);
            recordHostAction({
                meetingCode: roomCode,
                action: "ban-participant",
                actor: describeSocket(socket.id, roomCode),
                target: targetSnapshot,
            });

            return safeAck(ack, { ok: true, targetSocketId });
        })

        // Task 9.8 — Host or co-host renames a participant immediately across tiles and participant list.
        socket.on("rename-participant", (payload, ack) => {
            const roomCode = socketRoom[socket.id];
            const targetSocketId = typeof payload?.targetSocketId === "string" ? payload.targetSocketId : null;
            const rawName = typeof payload?.newName === "string" ? payload.newName : "";

            if (!roomCode || !connections[roomCode]) {
                return safeAck(ack, {
                    ok: false,
                    code: "NOT_IN_MEETING",
                    message: "You are not connected to this meeting.",
                });
            }

            if (!requireSocketPermission(socket.id, roomCode, ACTIONS.RENAME_PARTICIPANT, { targetSocketId, ack })) {
                return;
            }

            if (!targetSocketId || !connections[roomCode].includes(targetSocketId)) {
                return safeAck(ack, {
                    ok: false,
                    code: "TARGET_NOT_FOUND",
                    message: "Participant is no longer in this meeting.",
                });
            }

            const targetIdentity = socketIdentity[targetSocketId];
            const isGuest = Boolean(targetIdentity?.guest);
            const cleaned = rawName.trim().replace(/\s+/g, " ");

            if (isGuest) {
                const validation = validateGuestName(cleaned);
                if (!validation.valid) {
                    return safeAck(ack, { ok: false, code: "INVALID_NAME", message: validation.error });
                }
            } else if (cleaned.length < 2 || cleaned.length > 30) {
                return safeAck(ack, {
                    ok: false,
                    code: "INVALID_NAME",
                    message: "Display name must be between 2 and 30 characters.",
                });
            }

            const previousName = participants[roomCode]?.[targetSocketId] || null;
            const otherParticipants = { ...(participants[roomCode] || {}) };
            delete otherParticipants[targetSocketId];
            const assignedName = assignUniqueRoomName(otherParticipants, cleaned, isGuest);
            participants[roomCode][targetSocketId] = assignedName;
            if (targetIdentity) targetIdentity.displayName = cleaned;

            io.to(targetSocketId).emit("self-info", {
                socketId: targetSocketId,
                displayName: assignedName,
                role: participantRoles[roomCode]?.[targetSocketId],
                isGuest,
            });
            if (targetSocketId !== socket.id) {
                io.to(targetSocketId).emit("meeting-notice", {
                    message: `The host changed your name to ${assignedName}.`,
                });
            }
            for (const peerId of connections[roomCode]) {
                io.to(peerId).emit("participant-info", targetSocketId, assignedName);
            }
            logSocketHostAction(socket.id, roomCode, "rename-participant", targetSocketId, {
                from: previousName,
                to: assignedName,
            });

            return safeAck(ack, { ok: true, targetSocketId, displayName: assignedName });
        })

        socket.on("leave-call", () => {
            socketLeaveReason[socket.id] = "left";
        })

        socket.on("disconnect", () => {
            console.log(`Socket ${socket.id} disconnected`);
            delete socketUserIds[socket.id];
            delete timeOnline[socket.id];
            clearSocketRateLimits(socket.id);
            const participantKey = socketIdentity[socket.id]?.participantKey;
            leaveCurrentMeeting(socket.id, "connection lost");
            // Per-person limits go once their last connection is gone.
            if (participantKey && !Object.values(socketIdentity).some((i) => i.participantKey === participantKey)) {
                clearSocketRateLimits(participantKey);
            }
        })
    })

    return io;
};

const getActiveParticipantCount = (code) => {
    if (!code) return 0;
    const suffix = `/${code.toLowerCase()}`;
    let count = 0;
    for (const [roomKey, sockets] of Object.entries(connections)) {
        const normalized = String(roomKey).split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase();
        if (normalized === code.toLowerCase() || normalized.endsWith(suffix)) {
            count += Array.isArray(sockets) ? sockets.length : 0;
        }
    }
    return count;
};

// Task 11.5 — Active participant names and user IDs for the pre-join meeting info preview.
const getActiveParticipantsSummary = (code) => {
    if (!code) return [];
    const suffix = `/${code.toLowerCase()}`;
    const result = [];
    for (const [roomKey, sockets] of Object.entries(connections)) {
        const normalized = String(roomKey).split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase();
        if (normalized === code.toLowerCase() || normalized.endsWith(suffix)) {
            for (const socketId of sockets || []) {
                result.push({
                    name: participants[roomKey]?.[socketId] || "Participant",
                    userId: socketUserIds[socketId] || null,
                });
            }
        }
    }
    return result;
};

export {
    getActiveParticipantCount,
    getActiveParticipantsSummary,
    cancelEmptyRoomTimer,
    broadcastMeetingEnded,
    broadcastMeetingSettings,
    broadcastRoleChange,
    admitAllWaitingInRoom,
};
export default connectToSocket;
