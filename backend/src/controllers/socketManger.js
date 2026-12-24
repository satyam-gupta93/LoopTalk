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
import jwt from "jsonwebtoken";

let connections = {};
let messages = {};
let timeOnline = {};
// Store participant names
let participants = {};
// Task 7.1 — Role of every admitted socket, per meeting code: code -> { socketId: role }.
const participantRoles = {};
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

const removeFromWaitingRoom = (socketId) => {
    for (const [code, entries] of waitingRoomSockets.entries()) {
        if (entries.delete(socketId) && entries.size === 0) {
            waitingRoomSockets.delete(code);
        }
    }
};

const loadMeetingIntoCache = async (code) => {
    const meeting = await Meeting.findOne({ code }).select("hostId coHostIds coHostGuestIds settings");
    if (!meeting) return null;
    const entry = {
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
    for (const socketId of getSocketIdsForCode(key)) {
        ioInstance?.to(socketId).emit("meeting-settings-updated", { code: key, ...payload });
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
            await Meeting.updateOne(
                { code: key, status: "live" },
                { $set: { status: "ended", endedAt: new Date(), emptySince: null } }
            );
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
    removeFromWaitingRoom(socketId);

    const attendanceInfo = socketAttendance[socketId];
    const leaveReason = socketLeaveReason[socketId] || defaultReason;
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

    if (connections[roomCode].length === 0) {
        delete connections[roomCode];
        delete participants[roomCode];
        delete participantRoles[roomCode];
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
        }
    }
    const waiting = waitingRoomSockets.get(key);
    if (waiting) {
        for (const socketId of waiting.keys()) {
            ioInstance?.to(socketId).emit("meeting-ended", { code: key });
        }
        waitingRoomSockets.delete(key);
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

            const reject = (code, message) => {
                safeAck(callback, { ok: false, code, message });
                io.to(socket.id).emit("join-rejected", { code, message });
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

            let check;
            try {
                check = await runOrderedJoinChecks({
                    code: joinCode,
                    accessToken,
                    guestPass,
                    password,
                    reconnectGraceEntry,
                    wasAdmitted,
                });
            } catch (err) {
                console.error("Ordered join check failed:", err);
                return reject("ERROR", "Something went wrong. Please try again shortly.");
            }

            if (!check.ok) {
                return reject(check.code, check.message);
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
                if (!waitingRoomSockets.has(joinCode)) {
                    waitingRoomSockets.set(joinCode, new Map());
                }
                waitingRoomSockets.get(joinCode).set(socket.id, {
                    socketId: socket.id,
                    path: joinCode,
                    displayName,
                    userId,
                    guest,
                });
                io.to(socket.id).emit("waiting-room", {
                    code: joinCode,
                    message: "Waiting for the host to let you in...",
                });
                safeAck(callback, { ok: true, status: "waiting" });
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
            loadMeetingIntoCache(joinCode).catch((err) =>
                console.error("Failed to load meeting settings:", err)
            );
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
                io.to(connections[roomKey][a]).emit("user-joined", socket.id, connections[roomKey], participants[roomKey], participantRoles[roomKey], getGuestFlags(roomKey))
            }

            if (check.role === ROLES.HOST) {
                cancelHostAbsenceTimer(roomKey);
                hostHandoverPending.delete(roomKey);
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

        socket.on("chat-message", (data, clientSender, ack) => {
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
            if (text.length > 2000) {
                return safeAck(ack, { ok: false, code: "MESSAGE_TOO_LONG", message: "Message must be at most 2000 characters." });
            }

            // Task 6.6 / 13.3 — Slow down rapid chat spam without silently dropping.
            if (!checkSocketRateLimit(socket.id, "chat-message", { max: 5, windowMs: 3000 })) {
                const msg = "You're sending messages too fast. Please wait a moment.";
                io.to(socket.id).emit("chat-blocked", msg);
                return safeAck(ack, { ok: false, code: "RATE_LIMITED", message: msg });
            }

            const sender = participants[matchingRoom]?.[socket.id] || clientSender;

            if (messages[matchingRoom] === undefined) {
                messages[matchingRoom] = [];
            }

            messages[matchingRoom].push({ sender, data: text, "socket-id-sender": socket.id });

            connections[matchingRoom].forEach((elem) => {
                io.to(elem).emit("chat-message", text, sender, socket.id);
            });
            return safeAck(ack, { ok: true });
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

        socket.on("leave-call", () => {
            socketLeaveReason[socket.id] = "left";
        })

        socket.on("disconnect", () => {
            console.log(`Socket ${socket.id} disconnected`);
            delete socketUserIds[socket.id];
            delete timeOnline[socket.id];
            clearSocketRateLimits(socket.id);
            leaveCurrentMeeting(socket.id, "connection lost");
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

export {
    getActiveParticipantCount,
    cancelEmptyRoomTimer,
    broadcastMeetingEnded,
    broadcastMeetingSettings,
    broadcastRoleChange,
};
export default connectToSocket;
