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

let connections = {};
let messages = {};
let timeOnline = {};
// Store participant names
let participants = {};
// Task 5.5 — Track 5-minute empty-room timers per meeting code.
const emptyRoomTimers = new Map();
const EMPTY_ROOM_TIMEOUT_MS = 5 * 60 * 1000;
let ioInstance = null;
// Signed-in user behind each socket (from the access token sent with join-call).
const socketUserIds = {};
// Task 5.7 — Track active attendance key and explicit leave reason per socket.
const socketAttendance = {};
const socketLeaveReason = {};
// Task 5.6 — Roles and settings per meeting code, kept in sync with settings updates.
const meetingCache = new Map();

const loadMeetingIntoCache = async (code) => {
    const meeting = await Meeting.findOne({ code }).select("hostId coHostIds settings");
    if (!meeting) return null;
    const entry = {
        hostId: meeting.hostId ? String(meeting.hostId) : null,
        coHostIds: (meeting.coHostIds || []).map(String),
        settings: meeting.settings?.toObject ? meeting.settings.toObject() : { ...meeting.settings },
    };
    meetingCache.set(code, entry);
    return entry;
};

const isPrivilegedSocket = (socketId, code) => {
    const userId = socketUserIds[socketId];
    const entry = meetingCache.get(code);
    if (!userId || !entry) return false;
    return entry.hostId === userId || entry.coHostIds.includes(userId);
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

const broadcastMeetingEnded = (code) => {
    if (!code) return;
    const key = code.toLowerCase();
    cancelEmptyRoomTimer(key);
    for (const [roomKey, sockets] of Object.entries(connections)) {
        if (extractCodeFromRoomKey(roomKey) === key) {
            for (const socketId of sockets) {
                socketLeaveReason[socketId] = "meeting ended";
                ioInstance?.to(socketId).emit("meeting-ended", { code: key });
            }
            delete connections[roomKey];
        }
    }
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

        socket.on("join-call", (path, username, accessToken) => {
            console.log(`User ${username} joining call at ${path}`);

            if (accessToken) {
                try {
                    socketUserIds[socket.id] = String(verifyAccessToken(accessToken).sub);
                } catch {
                    // Invalid or expired token: treat as a regular participant.
                }
            }
            
            if (connections[path] === undefined) {
                connections[path] = []
            }
            connections[path].push(socket.id)

            // Task 5.5 — Mark meeting live and cancel any pending 5-minute empty timer.
            const joinCode = extractCodeFromRoomKey(path);
            if (joinCode) {
                markMeetingLive(joinCode);
                loadMeetingIntoCache(joinCode).catch((err) =>
                    console.error("Failed to load meeting settings:", err)
                );
                // Task 5.7 — Record join (or merge reconnect within 30s).
                recordJoin({
                    code: joinCode,
                    userId: socketUserIds[socket.id] || null,
                    displayName: username || "Anonymous",
                })
                    .then((record) => {
                        if (record) socketAttendance[socket.id] = record;
                    })
                    .catch((err) => console.error("Failed to record join attendance:", err));
            }

            // Store participant name
            if (participants[path] === undefined) {
                participants[path] = {}
            }
            participants[path][socket.id] = username || 'Anonymous'
            
            console.log(`Current participants in ${path}:`, participants[path]);

            timeOnline[socket.id] = new Date();

            // Send participant info to all users in the room
            for (let a = 0; a < connections[path].length; a++) {
                io.to(connections[path][a]).emit("user-joined", socket.id, connections[path], participants[path])
            }

            if (messages[path] !== undefined) {
                for (let a = 0; a < messages[path].length; ++a) {
                    io.to(socket.id).emit("chat-message", messages[path][a]['data'],
                        messages[path][a]['sender'], messages[path][a]['socket-id-sender'])
                }
            }
        })

        socket.on("signal", (toId, message) => {
            io.to(toId).emit("signal", socket.id, message);
        })

        socket.on("chat-message", (data, sender) => {
            const [matchingRoom, found] = Object.entries(connections)
                .reduce(([room, isFound], [roomKey, roomValue]) => {
                    if (!isFound && roomValue.includes(socket.id)) {
                        return [roomKey, true];
                    }
                    return [room, isFound];
                }, ['', false]);

            if (found === true) {
                const chatCode = extractCodeFromRoomKey(matchingRoom);
                const chatSettings = chatCode ? meetingCache.get(chatCode)?.settings : null;
                if (chatSettings?.allowChat === false && !isPrivilegedSocket(socket.id, chatCode)) {
                    io.to(socket.id).emit("chat-blocked", "The host has disabled chat.");
                    return;
                }

                if (messages[matchingRoom] === undefined) {
                    messages[matchingRoom] = []
                }

                messages[matchingRoom].push({ 'sender': sender, "data": data, "socket-id-sender": socket.id })
                console.log("message", matchingRoom, ":", sender, data)

                connections[matchingRoom].forEach((elem) => {
                    io.to(elem).emit("chat-message", data, sender, socket.id)
                })
            }
        })

        socket.on("leave-call", () => {
            socketLeaveReason[socket.id] = "left";
        })

        socket.on("disconnect", () => {
            console.log(`Socket ${socket.id} disconnected`);
            delete socketUserIds[socket.id];

            const attendanceInfo = socketAttendance[socket.id];
            const leaveReason = socketLeaveReason[socket.id] || "connection lost";
            delete socketAttendance[socket.id];
            delete socketLeaveReason[socket.id];

            if (attendanceInfo) {
                recordLeave({
                    meetingId: attendanceInfo.meetingId,
                    participantKey: attendanceInfo.participantKey,
                    leaveReason,
                }).catch((err) => console.error("Failed to record leave attendance:", err));
            }
            var diffTime = Math.abs(timeOnline[socket.id] - new Date())
            var key

            for (const [k, v] of JSON.parse(JSON.stringify(Object.entries(connections)))) {
                for (let a = 0; a < v.length; ++a) {
                    if (v[a] === socket.id) {
                        key = k

                        for (let a = 0; a < connections[key].length; ++a) {
                            io.to(connections[key][a]).emit('user-left', socket.id)
                        }

                        var index = connections[key].indexOf(socket.id)
                        connections[key].splice(index, 1)

                        // Remove participant name
                        if (participants[key]) {
                            delete participants[key][socket.id]
                            console.log(`Remaining participants in ${key}:`, participants[key]);
                        }

                        if (connections[key].length === 0) {
                            delete connections[key]
                            delete participants[key]
                            console.log(`Room ${key} is now empty`);
                            // Task 5.5 — Start 5-minute empty-room timer if nobody remains.
                            const emptyCode = extractCodeFromRoomKey(key);
                            if (emptyCode && getActiveParticipantCount(emptyCode) === 0) {
                                scheduleEmptyRoomEnd(emptyCode);
                            }
                        }
                    }
                }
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

export {
    getActiveParticipantCount,
    cancelEmptyRoomTimer,
    broadcastMeetingEnded,
    broadcastMeetingSettings,
};
export default connectToSocket;
