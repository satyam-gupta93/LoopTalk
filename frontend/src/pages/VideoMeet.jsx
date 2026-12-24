
import React, { useContext, useEffect, useRef, useState } from 'react'
import io from "socket.io-client";
import server from '../../environment';
import { AuthContext } from '../contexts/AuthContext';
import MeetingSettingsPanel from '../components/MeetingSettingsPanel';
import RoleBadge, { getRoleChangeNotice } from '../components/RoleBadge';
import { 
  Video,
  VideoOff,
  Mic,
  MicOff,
  PhoneOff,
  MonitorUp,
  MonitorX,
  MessageSquare,
  Send,
  Settings,
  Users,
  X
} from 'lucide-react';

const server_url = server;

var connections = {};

const peerConfigConnections = {
    "iceServers": [
        { "urls": "stun:stun.l.google.com:19302" },
        { "urls": "stun:stun1.l.google.com:19302" },
        { "urls": "stun:stun2.l.google.com:19302" }
    ],
    // Add these for better performance
    iceCandidatePoolSize: 10
}

const playArrivalChime = () => {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const playTone = (freq, start, duration) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(freq, start);
            gain.gain.setValueAtTime(0.0001, start);
            gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(start);
            osc.stop(start + duration);
        };
        playTone(660, now, 0.14);
        playTone(880, now + 0.12, 0.2);
        setTimeout(() => ctx.close().catch(() => {}), 500);
    } catch {
        // Ignore if browser blocks autoplay audio before user interaction.
    }
};

const formatWaitDuration = (joinedAt, nowMs) => {
    const secs = Math.max(0, Math.floor((nowMs - (joinedAt || nowMs)) / 1000));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${String(rem).padStart(2, "0")}`;
};

const initialsOf = (name) => {
    const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const VideoMeet = ({ meetingCode, initialPreview, guest = null, onJoinRejected }) => {

    const { userData, getAccessToken } = useContext(AuthContext);

    // Task 5.6 — Live meeting settings and the current user's role.
    const [meetingSettings, setMeetingSettings] = useState(initialPreview?.settings || {});
    const [hasMeetingPassword, setHasMeetingPassword] = useState(Boolean(initialPreview?.hasPassword));
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [notices, setNotices] = useState([]);

    const currentUserId = userData?.id ? String(userData.id) : null;
    // Task 7.1 — The server's role (from self-info) is authoritative once joined; the preview is only a pre-join guess.
    const previewRole = guest || !currentUserId
        ? "guest"
        : [initialPreview?.hostId, initialPreview?.returningCreatorId]
            .filter(Boolean)
            .some((id) => String(id) === currentUserId)
            ? "host"
            : (initialPreview?.coHostIds || []).map(String).includes(currentUserId)
                ? "cohost"
                : "participant";
    const [myRole, setMyRole] = useState(previewRole);
    const myRoleRef = useRef(myRole);
    myRoleRef.current = myRole;
    const [participantRoles, setParticipantRoles] = useState({});
    const [guestFlags, setGuestFlags] = useState({});
    const [showParticipants, setShowParticipants] = useState(false);
    // Task 8.2 / 8.3 — Waiting room queue, arrival alert, and live wait-duration clock (host & co-hosts only).
    const [waitingList, setWaitingList] = useState([]);
    const [waitingAlert, setWaitingAlert] = useState(null);
    const [waitingNow, setWaitingNow] = useState(() => Date.now());
    const isHost = myRole === "host";
    const isCoHost = myRole === "cohost";
    const isPrivileged = isHost || isCoHost;

    useEffect(() => {
        if (!isPrivileged || waitingList.length === 0) return;
        setWaitingNow(Date.now());
        const id = setInterval(() => setWaitingNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [isPrivileged, waitingList.length]);

    const canChat = isPrivileged || meetingSettings.allowChat !== false;
    const canShareScreen = isPrivileged || meetingSettings.allowScreenShare !== false;
    const canUnmute = isPrivileged || meetingSettings.allowSelfUnmute !== false;
    const canRename = isPrivileged || meetingSettings.allowSelfRename !== false;

    const settingsRef = useRef(meetingSettings);
    settingsRef.current = meetingSettings;

    const pushNotice = (text) => {
        const id = `${Date.now()}-${Math.random()}`;
        setNotices((prev) => [...prev, { id, text }]);
        setTimeout(() => {
            setNotices((prev) => prev.filter((notice) => notice.id !== id));
        }, 5000);
    };

    var socketRef = useRef();
    let socketIdRef = useRef();

    let localVideoref = useRef();
    const waitingVideoRef = useRef(null);

    let [videoAvailable, setVideoAvailable] = useState(true);
    let [audioAvailable, setAudioAvailable] = useState(true);
    let [video, setVideo] = useState([]);
    let [audio, setAudio] = useState();
    let [screen, setScreen] = useState();
    let [showModal, setModal] = useState(true);
    let [screenAvailable, setScreenAvailable] = useState();
    let [messages, setMessages] = useState([])
    let [message, setMessage] = useState("");
    let [chatError, setChatError] = useState("");
    let [sendingChat, setSendingChat] = useState(false);
    let [newMessages, setNewMessages] = useState(3);
    let [askForUsername, setAskForUsername] = useState(true);
    let [meetingPassword, setMeetingPassword] = useState("");
    let [passwordError, setPasswordError] = useState("");
    let [waitingMessage, setWaitingMessage] = useState("");
    let [duplicateTabWarning, setDuplicateTabWarning] = useState(false);
    // Task 6.5 — Automatic reconnect within 30s & "Connection lost" after 30s.
    let [reconnecting, setReconnecting] = useState(false);
    let [connectionLost, setConnectionLost] = useState(false);
    const hasJoinedRef = useRef(false);
    const reconnectTimerRef = useRef(null);
    // Guests keep the name on their pass; registered users start from their account name.
    let [username, setUsername] = useState(() =>
        guest?.displayName ||
        userData?.meetingPreferences?.defaultDisplayName ||
        userData?.name ||
        ""
    );

    const onJoinRejectedRef = useRef(onJoinRejected);
    onJoinRejectedRef.current = onJoinRejected;

    const closeAllPeerConnections = () => {
        for (const id of Object.keys(connections)) {
            try {
                connections[id]?.close();
            } catch (e) { }
            delete connections[id];
        }
    };

    // Task 6.4 / 15.7 — Detect if the same meeting is already open in another tab of this browser.
    useEffect(() => {
        if (!meetingCode || typeof BroadcastChannel === "undefined") return undefined;
        const tabId = `${Date.now()}-${Math.random()}`;
        const channel = new BroadcastChannel("looptalk-meeting-tabs");

        const handleMessage = (event) => {
            const msg = event.data;
            if (!msg || msg.code !== meetingCode || msg.tabId === tabId) return;
            if (msg.type === "meeting-tab-ping") {
                setDuplicateTabWarning(true);
                channel.postMessage({ type: "meeting-tab-pong", code: meetingCode, tabId });
            } else if (msg.type === "meeting-tab-pong") {
                setDuplicateTabWarning(true);
            }
        };

        channel.addEventListener("message", handleMessage);
        channel.postMessage({ type: "meeting-tab-ping", code: meetingCode, tabId });

        return () => {
            channel.removeEventListener("message", handleMessage);
            channel.close();
        };
    }, [meetingCode]);

    const clearReconnectTimer = () => {
        if (reconnectTimerRef.current) {
            clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
        }
    };

    useEffect(() => {
        return () => {
            // Task 6.3 — Leaving this meeting (e.g. navigating to another meeting in the same tab)
            // cleanly records attendance leave and tears down all media & peer connections.
            clearReconnectTimer();
            try {
                socketRef.current?.emit("leave-call")
                socketRef.current?.disconnect()
            } catch (e) { }
            closeAllPeerConnections();
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch (e) { }
        }
    }, []);

    const videoRef = useRef([])
    let [videos, setVideos] = useState([])
    
    // NEW: Store participant names mapped to socket IDs
    let [participants, setParticipants] = useState({});

    useEffect(() => {
        console.log("HELLO");
        getPermissions();
    }, []);  

    let getDislayMedia = () => {
        if (screen) {
            if (navigator.mediaDevices.getDisplayMedia) {
                navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
                    .then(getDislayMediaSuccess)
                    .then((stream) => { })
                    .catch((e) => console.log(e))
            }
        }
    }

    const getPermissions = async () => {
        try {
            const videoPermission = await navigator.mediaDevices.getUserMedia({ video: true });
            if (videoPermission) {
                setVideoAvailable(true);
                console.log('Video permission granted');
            } else {
                setVideoAvailable(false);
                console.log('Video permission denied');
            }

            const audioPermission = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (audioPermission) {
                setAudioAvailable(true);
                console.log('Audio permission granted');
            } else {
                setAudioAvailable(false);
                console.log('Audio permission denied');
            }

            if (navigator.mediaDevices.getDisplayMedia) {
                setScreenAvailable(true);
            } else {
                setScreenAvailable(false);
            }

            if (videoAvailable || audioAvailable) {
                const userMediaStream = await navigator.mediaDevices.getUserMedia({ video: videoAvailable, audio: audioAvailable });
                if (userMediaStream) {
                    window.localStream = userMediaStream;
                    if (localVideoref.current) {
                        localVideoref.current.srcObject = userMediaStream;
                    }
                }
            }
        } catch (error) {
            console.log(error);
        }
    };

    useEffect(() => {
        if (video !== undefined && audio !== undefined) {
            getUserMedia();
            console.log("SET STATE HAS ", video, audio);
        }
    }, [video, audio])

    let getMedia = () => {
        // Entry settings apply to participants; host and co-hosts join as they choose.
        const applyEntryRules = !isPrivileged;
        setVideo(videoAvailable && !(applyEntryRules && settingsRef.current.cameraOffOnEntry));
        setAudio(audioAvailable && !(applyEntryRules && settingsRef.current.muteOnEntry));
        connectToSocketServer();
    }

    let getUserMediaSuccess = (stream) => {
        try {
            window.localStream.getTracks().forEach(track => track.stop())
        } catch (e) { console.log(e) }

        window.localStream = stream
        localVideoref.current.srcObject = stream

        for (let id in connections) {
            if (id === socketIdRef.current) continue

            connections[id].addStream(window.localStream)

            connections[id].createOffer().then((description) => {
                console.log(description)
                connections[id].setLocalDescription(description)
                    .then(() => {
                        socketRef.current.emit('signal', id, JSON.stringify({ 'sdp': connections[id].localDescription }))
                    })
                    .catch(e => console.log(e))
            })
        }

        stream.getTracks().forEach(track => track.onended = () => {
            setVideo(false);
            setAudio(false);

            try {
                let tracks = localVideoref.current.srcObject.getTracks()
                tracks.forEach(track => track.stop())
            } catch (e) { console.log(e) }

            let blackSilence = (...args) => new MediaStream([black(...args), silence()])
            window.localStream = blackSilence()
            localVideoref.current.srcObject = window.localStream

            for (let id in connections) {
                connections[id].addStream(window.localStream)

                connections[id].createOffer().then((description) => {
                    connections[id].setLocalDescription(description)
                        .then(() => {
                            socketRef.current.emit('signal', id, JSON.stringify({ 'sdp': connections[id].localDescription }))
                        })
                        .catch(e => console.log(e))
                })
            }
        })
    }

    let getUserMedia = () => {
        if ((video && videoAvailable) || (audio && audioAvailable)) {
            navigator.mediaDevices.getUserMedia({ video: video, audio: audio })
                .then(getUserMediaSuccess)
                .then((stream) => { })
                .catch((e) => console.log(e))
        } else {
            try {
                let tracks = localVideoref.current.srcObject.getTracks()
                tracks.forEach(track => track.stop())
            } catch (e) { }
        }
    }

    let getDislayMediaSuccess = (stream) => {
        console.log("HERE")
        try {
            window.localStream.getTracks().forEach(track => track.stop())
        } catch (e) { console.log(e) }

        window.localStream = stream
        localVideoref.current.srcObject = stream

        for (let id in connections) {
            if (id === socketIdRef.current) continue

            connections[id].addStream(window.localStream)

            connections[id].createOffer().then((description) => {
                connections[id].setLocalDescription(description)
                    .then(() => {
                        socketRef.current.emit('signal', id, JSON.stringify({ 'sdp': connections[id].localDescription }))
                    })
                    .catch(e => console.log(e))
            })
        }

        stream.getTracks().forEach(track => track.onended = () => {
            setScreen(false)

            try {
                let tracks = localVideoref.current.srcObject.getTracks()
                tracks.forEach(track => track.stop())
            } catch (e) { console.log(e) }

            let blackSilence = (...args) => new MediaStream([black(...args), silence()])
            window.localStream = blackSilence()
            localVideoref.current.srcObject = window.localStream

            getUserMedia()
        })
    }

    let gotMessageFromServer = (fromId, message) => {
        var signal = JSON.parse(message)

        if (fromId !== socketIdRef.current) {
            if (signal.sdp) {
                connections[fromId].setRemoteDescription(new RTCSessionDescription(signal.sdp)).then(() => {
                    if (signal.sdp.type === 'offer') {
                        connections[fromId].createAnswer().then((description) => {
                            connections[fromId].setLocalDescription(description).then(() => {
                                socketRef.current.emit('signal', fromId, JSON.stringify({ 'sdp': connections[fromId].localDescription }))
                            }).catch(e => console.log(e))
                        }).catch(e => console.log(e))
                    }
                }).catch(e => console.log(e))
            }

            if (signal.ice) {
                connections[fromId].addIceCandidate(new RTCIceCandidate(signal.ice)).catch(e => console.log(e))
            }
        }
    }

    let connectToSocketServer = () => {
        socketRef.current = io.connect(server_url, {
            secure: false,
            reconnection: true,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 3000,
        })

        socketRef.current.on('signal', gotMessageFromServer)

        socketRef.current.on('meeting-settings-updated', (payload) => {
            applySettingsUpdateRef.current?.(payload)
        })

        socketRef.current.on('chat-blocked', (text) => {
            pushNotice(text || "The host has disabled chat.")
        })

        socketRef.current.on('permission-denied', (payload) => {
            pushNotice(payload?.message || "You don't have permission to do that.")
        })

        socketRef.current.on('meeting-notice', (payload) => {
            if (payload?.message) pushNotice(payload.message)
        })

        // Task 7.4 — Immediate role badge updates and role-change notices.
        socketRef.current.on('role-updated', (payload) => {
            if (payload?.roles) {
                setParticipantRoles(payload.roles)
            } else if (payload?.socketId && payload?.role) {
                setParticipantRoles((prev) => ({ ...prev, [payload.socketId]: payload.role }))
            }
            if (payload?.socketId && payload.socketId === socketIdRef.current && payload?.role) {
                const prevRole = myRoleRef.current
                setMyRole(payload.role)
                const notice = payload.notice || getRoleChangeNotice(payload.role, prevRole)
                if (notice) pushNotice(notice)
            } else if (payload?.broadcastNotice) {
                pushNotice(payload.broadcastNotice)
            }
        })

        socketRef.current.on('meeting-ended', () => {
            clearReconnectTimer()
            hasJoinedRef.current = false
            try {
                let tracks = localVideoref.current.srcObject.getTracks()
                tracks.forEach(track => track.stop())
            } catch (e) { }
            window.location.href = `/${meetingCode}`
        })

        socketRef.current.on('join-rejected', (payload) => {
            clearReconnectTimer()
            setReconnecting(false)
            if (payload?.code === "PASSWORD_REQUIRED" || payload?.code === "INCORRECT_PASSWORD") {
                setWaitingMessage("")
                setPasswordError(payload.message || "Incorrect password.")
                setAskForUsername(true)
                return
            }
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch (e) { }
            onJoinRejectedRef.current?.(payload)
        })

        socketRef.current.on('waiting-room', (payload) => {
            setWaitingMessage(payload?.message || "The host will let you in soon.")
        })

        // Task 8.1 — Live host/co-host presence update while waiting.
        socketRef.current.on('waiting-room-status', (payload) => {
            if (payload?.message) {
                setWaitingMessage(payload.message)
            }
        })

        // Task 8.2 — Arrival alerts and waiting count badge (host & co-hosts only).
        socketRef.current.on('waiting-room-updated', (payload) => {
            const list = Array.isArray(payload?.waitingList) ? payload.waitingList : []
            setWaitingList(list)
            if (list.length === 0) {
                setWaitingAlert(null)
                return
            }
            if (payload?.arrival) {
                setWaitingAlert(payload.arrival)
                playArrivalChime()
            } else {
                setWaitingAlert((current) =>
                    current && list.some((entry) => entry.socketId === current.socketId) ? current : null
                )
            }
        })

        // Task 8.2 / 8.4 — Admitted from the waiting room; immediately join the call.
        socketRef.current.on('waiting-room-admitted', async () => {
            setWaitingMessage("")
            let accessToken = null
            if (userData && !guest) {
                try {
                    accessToken = await getAccessToken()
                } catch (e) { }
            }
            socketRef.current?.emit(
                'join-call',
                window.location.href,
                username,
                accessToken,
                guest?.token || null,
                meetingPassword,
                false
            )
        })

        // Task 8.7 — Nobody admitted or denied within 10 minutes.
        socketRef.current.on('waiting-room-expired', (payload) => {
            setWaitingMessage("")
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch (e) { }
            onJoinRejectedRef.current?.({
                code: "WAITING_ROOM_EXPIRED",
                message: payload?.message || "No one responded. Please try again later.",
            })
        })

        // Task 8.3 / 8.5 — Denied from waiting room.
        socketRef.current.on('waiting-room-denied', (payload) => {
            setWaitingMessage("")
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch (e) { }
            onJoinRejectedRef.current?.({
                code: "WAITING_ROOM_DENIED",
                message: payload?.title || "The host didn't let you in",
                customMessage: payload?.message || "",
                retryAfterMs: payload?.retryAfterMs || 60000,
            })
        })

        socketRef.current.on('self-info', (payload) => {
            hasJoinedRef.current = true
            clearReconnectTimer()
            setReconnecting(false)
            setConnectionLost(false)
            if (payload?.displayName) {
                setUsername(payload.displayName)
            }
            if (payload?.role) {
                setMyRole(payload.role)
            }
        })

        socketRef.current.on('chat-message', addMessage)

        socketRef.current.on('user-left', (id) => {
            setVideos((videos) => videos.filter((video) => video.socketId !== id))
            setParticipants((prev) => {
                const updated = { ...prev };
                delete updated[id];
                return updated;
            })
            setParticipantRoles((prev) => {
                const updated = { ...prev };
                delete updated[id];
                return updated;
            })
        })

        socketRef.current.on('participant-info', (id, name) => {
            setParticipants((prev) => ({ ...prev, [id]: name }))
        })

        socketRef.current.on('disconnect', (reason) => {
            if (reason === "io client disconnect") return
            if (!hasJoinedRef.current) return
            setReconnecting(true)
            clearReconnectTimer()
            // Task 6.5 — Beyond 30 seconds, show "Connection lost" with Rejoin.
            reconnectTimerRef.current = setTimeout(() => {
                reconnectTimerRef.current = null
                setReconnecting(false)
                setConnectionLost(true)
                try {
                    socketRef.current?.disconnect()
                } catch (e) { }
                closeAllPeerConnections()
                setVideos([])
                videoRef.current = []
            }, 30000)
        })

        socketRef.current.on('connect', async () => {
            const isReconnect = hasJoinedRef.current
            if (isReconnect) {
                clearReconnectTimer()
                setReconnecting(false)
                closeAllPeerConnections()
                setVideos([])
                videoRef.current = []
            }
            // Registered users prove identity with their access token (silently renewed if needed);
            // guests prove identity with their meeting pass.
            let accessToken = null
            if (userData && !guest) {
                try {
                    accessToken = await getAccessToken()
                } catch (e) { }
            }
            socketIdRef.current = socketRef.current.id
            socketRef.current.emit(
                'join-call',
                window.location.href,
                username,
                accessToken,
                guest?.token || null,
                meetingPassword,
                isReconnect
            )
        })

        socketRef.current.on('user-joined', (id, clients, allParticipants, allRoles, allGuestFlags) => {
                if (allGuestFlags) {
                    setGuestFlags(allGuestFlags)
                }
                // NEW: Update participants with all current names
                console.log("Received participants:", allParticipants)
                if (allParticipants) {
                    setParticipants((prev) => ({ ...prev, ...allParticipants }))
                }
                if (allRoles) {
                    setParticipantRoles(allRoles)
                }

                clients.forEach((socketListId) => {
                    connections[socketListId] = new RTCPeerConnection(peerConfigConnections)
                    
                    connections[socketListId].onicecandidate = function (event) {
                        if (event.candidate != null) {
                            socketRef.current.emit('signal', socketListId, JSON.stringify({ 'ice': event.candidate }))
                        }
                    }

                    connections[socketListId].onaddstream = (event) => {
                        console.log("BEFORE:", videoRef.current);
                        console.log("FINDING ID: ", socketListId);

                        let videoExists = videoRef.current.find(video => video.socketId === socketListId);

                        if (videoExists) {
                            console.log("FOUND EXISTING");

                            setVideos(videos => {
                                const updatedVideos = videos.map(video =>
                                    video.socketId === socketListId ? { ...video, stream: event.stream } : video
                                );
                                videoRef.current = updatedVideos;
                                return updatedVideos;
                            });
                        } else {
                            console.log("CREATING NEW");
                            let newVideo = {
                                socketId: socketListId,
                                stream: event.stream,
                                autoplay: true,
                                playsinline: true
                            };

                            setVideos(videos => {
                                const updatedVideos = [...videos, newVideo];
                                videoRef.current = updatedVideos;
                                return updatedVideos;
                            });
                        }
                    };

                    if (window.localStream !== undefined && window.localStream !== null) {
                        connections[socketListId].addStream(window.localStream)
                    } else {
                        let blackSilence = (...args) => new MediaStream([black(...args), silence()])
                        window.localStream = blackSilence()
                        connections[socketListId].addStream(window.localStream)
                    }
                })

                if (id === socketIdRef.current) {
                    for (let id2 in connections) {
                        if (id2 === socketIdRef.current) continue

                        try {
                            connections[id2].addStream(window.localStream)
                        } catch (e) { }

                        connections[id2].createOffer().then((description) => {
                            connections[id2].setLocalDescription(description)
                                .then(() => {
                                    socketRef.current.emit('signal', id2, JSON.stringify({ 'sdp': connections[id2].localDescription }))
                                })
                                .catch(e => console.log(e))
                        })
                    }
                }
            })
    }

    let silence = () => {
        let ctx = new AudioContext()
        let oscillator = ctx.createOscillator()
        let dst = oscillator.connect(ctx.createMediaStreamDestination())
        oscillator.start()
        ctx.resume()
        return Object.assign(dst.stream.getAudioTracks()[0], { enabled: false })
    }
    
    let black = ({ width = 640, height = 480 } = {}) => {
        let canvas = Object.assign(document.createElement("canvas"), { width, height })
        canvas.getContext('2d').fillRect(0, 0, width, height)
        let stream = canvas.captureStream()
        return Object.assign(stream.getVideoTracks()[0], { enabled: false })
    }

    let handleVideo = () => {
        setVideo(!video);
    }
    
    let handleAudio = () => {
        if (!audio && !canUnmute) {
            pushNotice("The host has disabled unmuting.")
            return
        }
        setAudio(!audio)
    }

    useEffect(() => {
        if (screen !== undefined) {
            getDislayMedia();
        }
    }, [screen])
    
    let handleScreen = () => {
        if (!screen && !canShareScreen) {
            pushNotice("The host has disabled screen sharing.")
            return
        }
        setScreen(!screen);
    }

    const handleRenameSelf = () => {
        if (!canRename) {
            pushNotice("The host has disabled renaming.")
            return
        }
        const next = window.prompt("Enter your display name", username);
        if (next === null) return;
        const trimmed = next.trim();
        if (!trimmed || trimmed === username) return;
        socketRef.current?.emit("rename-self", trimmed, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "Could not update display name.");
                return;
            }
            if (res.displayName) setUsername(res.displayName);
        });
    }

    // Task 7.5 — Host promotes a participant/guest to co-host or removes co-host status.
    // Task 7.6 — Host permanently hands hosting to a registered participant.
    const handleTransferHost = (targetSocketId) => {
        if (!isHost || !socketRef.current) return;
        const name = participants[targetSocketId] || "this participant";
        if (!window.confirm(`Make ${name} the host? They will get full host controls and you will no longer be host.`)) return;
        socketRef.current.emit("transfer-host", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
            }
        });
    }

    const handleToggleCoHost = (targetSocketId, makeCoHost) => {
        if (!isHost || !socketRef.current) return;
        socketRef.current.emit("set-cohost", { targetSocketId, makeCoHost }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
            }
        });
    }

    // Task 8.2 / 8.4 — Admit a waiting user from the arrival alert (or waiting list).
    const handleAdmitWaiting = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        setWaitingAlert(null);
        socketRef.current.emit("admit-waiting", { targetSocketId }, (res) => {
            if (!res?.ok && res?.message) {
                pushNotice(res.message);
            }
        });
    }

    // Task 8.4 — Admit everyone currently waiting at once.
    const handleAdmitAllWaiting = () => {
        if (!isPrivileged || !socketRef.current) return;
        setWaitingAlert(null);
        socketRef.current.emit("admit-all-waiting", (res) => {
            if (!res?.ok && res?.message) {
                pushNotice(res.message);
            }
        });
    }

    // Task 8.3 / 8.5 — Deny a waiting user with an optional short message.
    const handleDenyWaiting = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const customMessage = window.prompt(
            "Optional message for this person (leave blank for none):",
            ""
        );
        if (customMessage === null) return;
        setWaitingAlert((cur) => (cur?.socketId === targetSocketId ? null : cur));
        socketRef.current.emit(
            "deny-waiting",
            { targetSocketId, message: customMessage.trim() },
            (res) => {
                if (!res?.ok && res?.message) {
                    pushNotice(res.message);
                }
            }
        );
    }

    // Stopping tracks programmatically doesn't fire `onended`, so switch back to the camera here.
    const stopScreenShare = () => {
        try {
            window.localStream.getTracks().forEach(track => track.stop())
        } catch (e) { }
        setScreen(false)
        getUserMedia()
    }

    const applySettingsUpdate = (payload) => {
        if (!payload?.settings) return
        setMeetingSettings(payload.settings)
        setHasMeetingPassword(Boolean(payload.hasPassword))
        ;(payload.notices || []).forEach(pushNotice)

        if (!isPrivileged && payload.settings.allowScreenShare === false && screen) {
            stopScreenShare()
        }
    }

    // Socket handlers are registered once, so they call the latest version through this ref.
    const applySettingsUpdateRef = useRef(applySettingsUpdate)
    applySettingsUpdateRef.current = applySettingsUpdate

    useEffect(() => {
        if (waitingMessage && waitingVideoRef.current && window.localStream) {
            waitingVideoRef.current.srcObject = window.localStream;
        }
    }, [waitingMessage]);

    const handleLeaveWaitingRoom = () => {
        try {
            socketRef.current?.emit("leave-waiting-room");
        } catch (e) { }
        handleEndCall();
    };

    let handleEndCall = () => {
        try {
            socketRef.current?.emit("leave-call")
            socketRef.current?.disconnect()
        } catch (e) { }
        try {
            let tracks = localVideoref.current.srcObject.getTracks()
            tracks.forEach(track => track.stop())
        } catch (e) { }
        window.location.href = "/home"
    }

    let openChat = () => {
        setModal(true);
        setNewMessages(0);
    }
    
    let closeChat = () => {
        setModal(false);
    }
    
    let handleMessage = (e) => {
        setMessage(e.target.value);
    }

    const addMessage = (data, sender, socketIdSender) => {
        setMessages((prevMessages) => [
            ...prevMessages,
            { sender: sender, data: data }
        ]);
        if (socketIdSender !== socketIdRef.current) {
            setNewMessages((prevNewMessages) => prevNewMessages + 1);
        }
    };

    let sendMessage = () => {
        const trimmed = message.trim();
        if (!canChat || !trimmed || sendingChat || !socketRef.current) return;
        setChatError("");
        setSendingChat(true);
        socketRef.current.emit('chat-message', trimmed, username, (res) => {
            setSendingChat(false);
            if (res?.ok) {
                setMessage("");
            } else {
                const msg = res?.message || "Could not send message. Please try again.";
                setChatError(msg);
            }
        });
    }

let connect = () => {
    if (hasMeetingPassword && !isPrivileged && !meetingPassword.trim()) {
        setPasswordError("Please enter the meeting password.");
        return;
    }
    setPasswordError("");
    setWaitingMessage("");
    setAskForUsername(false);

    // Ensure no stale peer connections or sockets remain from a previous meeting in this tab.
    try {
        socketRef.current?.disconnect();
    } catch (e) { }
    closeAllPeerConnections();

    // Start webcam + WebRTC + single socket connection.
    getMedia();
}

    const handleRejoinAfterDrop = () => {
        setConnectionLost(false);
        setReconnecting(false);
        hasJoinedRef.current = false;
        connect();
    };

  return (
     <div className="min-h-screen bg-slate-950">
            {reconnecting && (
                <div
                    role="status"
                    className="bg-sky-500/20 border-b border-sky-500/40 text-sky-200 px-4 py-2 text-sm text-center font-medium"
                >
                    Reconnecting...
                </div>
            )}
            {duplicateTabWarning && (
                <div
                    role="alert"
                    className="bg-amber-500/15 border-b border-amber-500/40 text-amber-200 px-4 py-2.5 text-sm"
                >
                    <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
                        <span>
                            You already have this meeting open in another tab. Having two tabs open can cause echo.
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handleEndCall}
                                className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold transition cursor-pointer"
                            >
                                Leave this tab
                            </button>
                            <button
                                type="button"
                                onClick={() => setDuplicateTabWarning(false)}
                                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
                            >
                                Dismiss
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {askForUsername === true ? (
                <div className="flex flex-col items-center justify-center min-h-screen px-4">
                    <div className="w-full max-w-md space-y-6">
                        <div className="flex items-center justify-center gap-3 mb-8">
                            <div className="w-12 h-12 rounded-lg bg-emerald-600 flex items-center justify-center">
                                <Video className="w-6 h-6 text-white" />
                            </div>
                            <h2 className="text-2xl font-semibold text-white">Loop Talk</h2>
                        </div>

                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-6">
                            <h2 className="text-2xl font-bold text-white text-center">Enter Lobby</h2>
                            
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-slate-300 mb-2">
                                        {guest ? "Joining as guest" : "Display name"}
                                    </label>
                                    <input
                                        type="text"
                                        value={username}
                                        onChange={(e) => setUsername(e.target.value)}
                                        readOnly={Boolean(guest) || !canRename}
                                        placeholder="Enter your name"
                                        className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition read-only:opacity-70 read-only:cursor-not-allowed"
                                        onKeyDown={(e) => e.key === 'Enter' && connect()}
                                    />
                                    {!guest && !canRename && (
                                        <p className="mt-1.5 text-xs text-slate-400">
                                            The host has disabled renaming.
                                        </p>
                                    )}
                                </div>

                                {hasMeetingPassword && !isPrivileged && (
                                    <div>
                                        <label htmlFor="join-meeting-password" className="block text-sm font-medium text-slate-300 mb-2">
                                            Meeting password
                                        </label>
                                        <input
                                            id="join-meeting-password"
                                            type="password"
                                            value={meetingPassword}
                                            onChange={(e) => {
                                                setMeetingPassword(e.target.value);
                                                if (passwordError) setPasswordError("");
                                            }}
                                            placeholder="Enter meeting password"
                                            className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition"
                                            onKeyDown={(e) => e.key === 'Enter' && connect()}
                                        />
                                        {passwordError && (
                                            <p role="alert" className="mt-1.5 text-xs text-red-400">
                                                {passwordError}
                                            </p>
                                        )}
                                    </div>
                                )}

                                <button
                                    onClick={connect}
                                    className="w-full px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition flex items-center justify-center gap-2"
                                >
                                    <Video className="w-5 h-5" />
                                    Connect
                                </button>

                                {isPrivileged && (
                                    <button
                                        type="button"
                                        onClick={() => setSettingsOpen(true)}
                                        className="w-full px-6 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-medium transition flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        <Settings className="w-5 h-5" />
                                        Meeting settings
                                    </button>
                                )}
                            </div>

                            <div className="relative rounded-xl overflow-hidden bg-slate-800 border border-slate-700">
                                <video 
                                    ref={localVideoref} 
                                    autoPlay 
                                    muted
                                    className="w-full h-48 object-cover"
                                />
                                <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700">
                                    <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
                                    <span className="text-xs text-white font-medium">Preview</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            ) : connectionLost ? (
                <div className="flex flex-col items-center justify-center min-h-screen px-4">
                    <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
                        <h2 className="text-2xl font-bold text-white">Connection lost</h2>
                        <p className="text-sm text-slate-400">
                            We couldn&apos;t reconnect within 30 seconds. Check your internet connection and try rejoining.
                        </p>
                        <div className="flex items-center justify-center gap-3 pt-1">
                            <button
                                type="button"
                                onClick={handleRejoinAfterDrop}
                                className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white transition cursor-pointer"
                            >
                                Rejoin
                            </button>
                            <button
                                type="button"
                                onClick={handleEndCall}
                                className="px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white transition cursor-pointer"
                            >
                                Back to Home
                            </button>
                        </div>
                    </div>
                </div>
            ) : waitingMessage ? (
                <div className="flex flex-col items-center justify-center min-h-screen px-4 py-8">
                    <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
                        <div className="space-y-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                                Waiting room
                            </p>
                            <h1 className="text-xl font-bold text-white truncate">
                                {initialPreview?.title || "LoopTalk meeting"}
                            </h1>
                        </div>

                        <div className="relative rounded-xl overflow-hidden bg-slate-800 border border-slate-700 aspect-video">
                            <video
                                ref={waitingVideoRef}
                                autoPlay
                                muted
                                playsInline
                                className="w-full h-full object-cover scale-x-[-1]"
                            />
                            <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full bg-slate-900/90 border border-slate-700">
                                <span className="text-xs text-white font-medium">{username}</span>
                            </div>
                        </div>

                        <div className="flex items-center justify-center gap-2.5">
                            <div className="w-4 h-4 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin shrink-0" />
                            <p className="text-sm font-medium text-slate-200">{waitingMessage}</p>
                        </div>

                        <button
                            type="button"
                            onClick={handleLeaveWaitingRoom}
                            className="w-full px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white transition cursor-pointer"
                        >
                            Leave
                        </button>
                    </div>
                </div>
            ) : (
                <div className="relative min-h-screen">
                    {showModal && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md h-[600px] flex flex-col">
                                <div className="flex items-center justify-between p-4 border-b border-slate-800">
                                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                                        <MessageSquare className="w-5 h-5 text-emerald-500" />
                                        Chat
                                    </h2>
                                    <button
                                        onClick={() => {
                                            setModal(false);
                                            setNewMessages(0);
                                        }}
                                        className="p-2 hover:bg-slate-800 rounded-lg transition"
                                    >
                                        <X className="w-5 h-5 text-slate-400" />
                                    </button>
                                </div>

                                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                                    {messages.length !== 0 ? (
                                        messages.map((item, index) => (
                                            <div key={index} className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                                                <p className="text-emerald-400 font-semibold text-sm mb-1">
                                                    {item.sender}
                                                </p>
                                                <p className="text-slate-200 text-sm">{item.data}</p>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="flex flex-col items-center justify-center h-full text-slate-500">
                                            <MessageSquare className="w-12 h-12 mb-2 opacity-50" />
                                            <p>No messages yet</p>
                                        </div>
                                    )}
                                </div>

                                <div className="p-4 border-t border-slate-800 space-y-2">
                                    {chatError && (
                                        <p role="alert" className="text-xs text-red-400">
                                            {chatError}
                                        </p>
                                    )}
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            value={message}
                                            onChange={(e) => {
                                                setMessage(e.target.value);
                                                if (chatError) setChatError("");
                                            }}
                                            placeholder={canChat ? "Type your message..." : "The host has disabled chat."}
                                            disabled={!canChat || sendingChat}
                                            className="flex-1 px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition disabled:opacity-60 disabled:cursor-not-allowed"
                                            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                                        />
                                        <button
                                            onClick={sendMessage}
                                            disabled={!canChat || sendingChat || !message.trim()}
                                            className="px-4 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <Send className="w-5 h-5" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {showParticipants && (
                        <div className="fixed right-4 top-4 bottom-24 w-96 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col z-50">
                            <div className="flex items-center justify-between p-4 border-b border-slate-800">
                                <h2 className="text-lg font-semibold text-white">
                                    Participants ({Math.max(1, Object.keys(participants).length)})
                                </h2>
                                <button
                                    onClick={() => setShowParticipants(false)}
                                    className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                                {isPrivileged && waitingList.length > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                                                Waiting ({waitingList.length})
                                            </p>
                                            <button
                                                type="button"
                                                onClick={handleAdmitAllWaiting}
                                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                                            >
                                                Admit all
                                            </button>
                                        </div>
                                        {waitingList.map((entry) => (
                                            <div
                                                key={entry.socketId}
                                                className="p-3 rounded-xl bg-slate-800/80 border border-amber-500/30 space-y-2.5"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    {entry.avatar ? (
                                                        <img
                                                            src={entry.avatar}
                                                            alt={entry.displayName}
                                                            className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-9 h-9 rounded-full bg-slate-700 border border-slate-600 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                                                            {initialsOf(entry.displayName)}
                                                        </div>
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-sm font-medium text-white truncate">
                                                                {entry.displayName}
                                                            </span>
                                                            <span
                                                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                                                                    entry.isGuest
                                                                        ? "bg-slate-700/80 text-slate-200 border-slate-600"
                                                                        : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                                                }`}
                                                            >
                                                                {entry.isGuest ? "Guest" : "Registered"}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-slate-400 mt-0.5">
                                                            Waiting {formatWaitDuration(entry.joinedAt, waitingNow)}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleAdmitWaiting(entry.socketId)}
                                                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                                                    >
                                                        Admit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDenyWaiting(entry.socketId)}
                                                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-red-600 text-xs font-semibold text-white transition cursor-pointer"
                                                    >
                                                        Deny
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <div className="space-y-2">
                                {Object.entries(participants).map(([id, name]) => {
                                    const role =
                                        id === socketIdRef.current ? myRole : participantRoles[id];
                                    const entryIsGuest =
                                        id === socketIdRef.current ? Boolean(guest) : Boolean(guestFlags[id]);
                                    return (
                                        <div
                                            key={id}
                                            className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-800/70 border border-slate-800"
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="text-sm text-white font-medium truncate">
                                                    {name}
                                                </span>
                                                <RoleBadge role={role} isGuest={entryIsGuest} />
                                            </div>
                                            {isHost && id !== socketIdRef.current && role !== "host" && (
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleCoHost(id, role !== "cohost")}
                                                        className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-medium text-white transition cursor-pointer"
                                                    >
                                                        {role === "cohost" ? "Remove co-host" : "Make co-host"}
                                                    </button>
                                                    {!entryIsGuest && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleTransferHost(id)}
                                                            className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-medium text-white transition cursor-pointer"
                                                        >
                                                            Make host
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="relative h-screen flex flex-col">
                        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4 bg-slate-950">
                            {videos.map((video) => (
                                <div 
                                    key={video.socketId}
                                    className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-800 shadow-xl"
                                >
                                    <video
                                        data-socket={video.socketId}
                                        ref={ref => {
                                            if (ref && video.stream) {
                                                ref.srcObject = video.stream;
                                            }
                                        }}
                                        autoPlay
                                        className="w-full h-full object-cover"
                                    />
                                    <div className="absolute bottom-3 left-3 flex items-center gap-1.5 max-w-[85%] px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700">
                                        <span className="text-xs text-white font-medium truncate">
                                            {participants[video.socketId] || 'Unknown'}
                                        </span>
                                        <RoleBadge role={participantRoles[video.socketId]} isGuest={Boolean(guestFlags[video.socketId])} />
                                    </div>

                                </div>
                            ))}
                        </div>

                        <div className="absolute bottom-24 right-4 w-64 rounded-xl overflow-hidden bg-slate-900 border-2 border-slate-800 shadow-2xl">
                            <video 
                                ref={localVideoref} 
                                autoPlay 
                                muted
                                className="w-full h-full object-cover"
                            />
                            <div className="absolute top-2 left-2 flex items-center gap-1.5 max-w-[92%] px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700">
                                <span className="text-xs text-white font-medium truncate">{username} (You)</span>
                                <RoleBadge role={myRole} isGuest={Boolean(guest)} />
                                {canRename && (
                                    <button
                                        type="button"
                                        onClick={handleRenameSelf}
                                        className="text-[11px] text-emerald-400 hover:text-emerald-300 underline cursor-pointer shrink-0"
                                    >
                                        Rename
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2">
                            <div className="flex items-center gap-3 px-6 py-3 bg-slate-900/95 backdrop-blur-sm border border-slate-800 rounded-2xl shadow-2xl">
                                <button
                                    onClick={handleVideo}
                                    className={`p-4 rounded-xl transition ${
                                        video 
                                            ? 'bg-slate-800 hover:bg-slate-700 text-white' 
                                            : 'bg-red-600 hover:bg-red-700 text-white'
                                    }`}
                                >
                                    {video ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
                                </button>

                                <button
                                    onClick={handleAudio}
                                    title={!audio && !canUnmute ? "The host has disabled unmuting" : undefined}
                                    className={`p-4 rounded-xl transition ${
                                        audio 
                                            ? 'bg-slate-800 hover:bg-slate-700 text-white' 
                                            : 'bg-red-600 hover:bg-red-700 text-white'
                                    } ${!audio && !canUnmute ? 'opacity-50 cursor-not-allowed' : ''}`}
                                >
                                    {audio ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6" />}
                                </button>

                                <button
                                    onClick={handleEndCall}
                                    className="p-4 rounded-xl bg-red-600 hover:bg-red-700 text-white transition"
                                >
                                    <PhoneOff className="w-6 h-6" />
                                </button>

                                {screenAvailable && (
                                    <button
                                        onClick={handleScreen}
                                        title={!screen && !canShareScreen ? "The host has disabled screen sharing" : undefined}
                                        className={`p-4 rounded-xl transition ${
                                            screen 
                                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white' 
                                                : 'bg-slate-800 hover:bg-slate-700 text-white'
                                        } ${!screen && !canShareScreen ? 'opacity-50 cursor-not-allowed' : ''}`}
                                    >
                                        {screen ? <MonitorUp className="w-6 h-6" /> : <MonitorX className="w-6 h-6" />}
                                    </button>
                                )}

                                <button
                                    onClick={() => {
                                        setShowParticipants((prev) => !prev);
                                        if (!showParticipants) setModal(false);
                                    }}
                                    aria-label="Participants"
                                    className={`relative p-4 rounded-xl transition ${
                                        showParticipants
                                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                            : 'bg-slate-800 hover:bg-slate-700 text-white'
                                    }`}
                                >
                                    <Users className="w-6 h-6" />
                                    <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 bg-slate-700 border border-slate-600 rounded-full flex items-center justify-center text-[11px] font-semibold">
                                        {Math.max(1, Object.keys(participants).length)}
                                    </span>
                                    {isPrivileged && waitingList.length > 0 && (
                                        <span
                                            aria-label={`${waitingList.length} waiting`}
                                            className="absolute -top-1 -left-1 min-w-5 h-5 px-1 bg-amber-500 text-slate-950 rounded-full flex items-center justify-center text-[11px] font-bold shadow"
                                        >
                                            +{waitingList.length}
                                        </span>
                                    )}
                                </button>

                                <button
                                    onClick={() => {
                                        setModal(!showModal);
                                        setShowParticipants(false);
                                        setNewMessages(0);
                                    }}
                                    className="relative p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition"
                                >
                                    <MessageSquare className="w-6 h-6" />
                                    {newMessages > 0 && (
                                        <span className="absolute -top-1 -right-1 w-6 h-6 bg-emerald-600 rounded-full flex items-center justify-center text-xs font-bold">
                                            {newMessages > 99 ? '99+' : newMessages}
                                        </span>
                                    )}
                                </button>

                                {isPrivileged && (
                                    <button
                                        onClick={() => setSettingsOpen(true)}
                                        aria-label="Meeting settings"
                                        className="p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition"
                                    >
                                        <Settings className="w-6 h-6" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isPrivileged && waitingAlert && waitingList.length > 0 && (
                <div
                    role="alert"
                    className="fixed top-4 right-4 z-[75] w-80 bg-slate-900 border border-amber-500/40 rounded-2xl p-4 shadow-2xl space-y-3"
                >
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                                Waiting room
                            </p>
                            <p className="text-sm font-medium text-white truncate mt-0.5">
                                {waitingAlert.displayName} wants to join
                            </p>
                            {waitingList.length > 1 && (
                                <p className="text-xs text-slate-400 mt-0.5">
                                    +{waitingList.length - 1} more waiting
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setWaitingAlert(null)}
                            aria-label="Dismiss alert"
                            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => handleAdmitWaiting(waitingAlert.socketId)}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                        >
                            Admit
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setWaitingAlert(null);
                                setShowParticipants(true);
                                setModal(false);
                            }}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white transition cursor-pointer"
                        >
                            View
                        </button>
                    </div>
                </div>
            )}

            {notices.length > 0 && (
                <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 pointer-events-none">
                    {notices.map((notice) => (
                        <div
                            key={notice.id}
                            role="status"
                            className="px-4 py-2 rounded-full bg-slate-800/95 border border-slate-700 text-sm text-white shadow-lg"
                        >
                            {notice.text}
                        </div>
                    ))}
                </div>
            )}

            {isPrivileged && (
                <MeetingSettingsPanel
                    isOpen={settingsOpen}
                    onClose={() => setSettingsOpen(false)}
                    meetingCode={meetingCode}
                    settings={meetingSettings}
                    hasPassword={hasMeetingPassword}
                    isHost={isHost}
                    onSaved={(meeting) => {
                        setMeetingSettings(meeting.settings)
                        setHasMeetingPassword(Boolean(meeting.hasPassword))
                    }}
                />
            )}
        </div>
  )
}

export default VideoMeet
