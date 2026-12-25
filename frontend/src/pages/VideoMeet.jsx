
import React, { useContext, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom';
import io from "socket.io-client";
import server from '../../environment';
import { AuthContext } from '../contexts/AuthContext';
import MeetingSettingsPanel from '../components/MeetingSettingsPanel';
import RoleBadge, { getRoleChangeNotice } from '../components/RoleBadge';
import { formatMeetingInvite } from '../utils/meetingInvite';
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
  MoreVertical,
  Lock,
  Unlock,
  ShieldCheck,
  Volume2,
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

const DEVICE_STORAGE_KEY = "looptalk.mediaDevices";

const loadSavedDevices = () => {
    try {
        const raw = localStorage.getItem(DEVICE_STORAGE_KEY);
        if (!raw) return { cameraId: "", micId: "", speakerId: "" };
        const parsed = JSON.parse(raw);
        return {
            cameraId: typeof parsed?.cameraId === "string" ? parsed.cameraId : "",
            micId: typeof parsed?.micId === "string" ? parsed.micId : "",
            speakerId: typeof parsed?.speakerId === "string" ? parsed.speakerId : "",
        };
    } catch {
        return { cameraId: "", micId: "", speakerId: "" };
    }
};

const saveDeviceChoices = (next) => {
    try {
        localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // ignore storage errors
    }
};

// Task 11.8 — Map getUserMedia errors to a user-facing problem type.
const classifyMediaError = (err) => {
    const name = err?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
        return "denied";
    }
    if (
        name === "NotFoundError" ||
        name === "DevicesNotFoundError" ||
        name === "OverconstrainedError" ||
        name === "ConstraintNotSatisfiedError"
    ) {
        return "notfound";
    }
    if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
        return "inuse";
    }
    return "other";
};

const isInsecureMediaContext = () =>
    (typeof window !== "undefined" && window.isSecureContext === false) ||
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia;

const isSpeakerSelectionSupported = () =>
    typeof HTMLMediaElement !== "undefined" &&
    typeof HTMLMediaElement.prototype.setSinkId === "function";

const IMPERSONATION_LABEL_RE = /\(\s*(host|co[-\s]?host|admin|moderator)\s*\)/i;

const validateDisplayName = (rawName, isGuest = false) => {
    const trimmed = String(rawName || "").trim();
    if (!trimmed) return "Display name is required.";
    if (trimmed.length < 2 || trimmed.length > 30) {
        return "Display name must be between 2 and 30 characters.";
    }
    if (isGuest && IMPERSONATION_LABEL_RE.test(trimmed)) {
        return "Display name cannot include role labels like (Host).";
    }
    return "";
};

const CHAT_URL_RE = /(https?:\/\/[^\s]+)/gi;
const MAX_CHAT_LENGTH = 1000;
const MAX_CHAT_HISTORY = 200;

const formatChatTime = (ts) => {
    try {
        return new Date(ts || Date.now()).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
        });
    } catch {
        return "";
    }
};

const renderChatTextWithLinks = (text) => {
    const raw = String(text || "");
    const parts = raw.split(CHAT_URL_RE);
    return parts.map((part, idx) => {
        if (/^https?:\/\//i.test(part)) {
            return (
                <a
                    key={idx}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-emerald-300 hover:text-emerald-200 break-all"
                >
                    {part}
                </a>
            );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
};

const initialsOf = (name) => {
    const cleaned = String(name || "?")
        .replace(/\([^)]*\)/g, " ")
        .trim();
    const parts = (cleaned || String(name || "?").trim()).split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const VideoMeet = ({ meetingCode, initialPreview, guest = null, invitePasscode = "", onJoinRejected }) => {

    const { userData, getAccessToken, updateMeetingSettings, endMeeting, getMeetingPassword } = useContext(AuthContext);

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
    // Task 12.1 / 12.2 — Live mic, camera, screen-share status and avatars per participant.
    const [participantMediaStatus, setParticipantMediaStatus] = useState({});
    const [participantAvatars, setParticipantAvatars] = useState({});
    const [showParticipants, setShowParticipants] = useState(false);
    // Task 12.4 — Live search filter for the participant panel.
    const [participantSearch, setParticipantSearch] = useState("");
    // Task 8.2 / 8.3 — Waiting room queue, arrival alert, and live wait-duration clock (host & co-hosts only).
    const [waitingList, setWaitingList] = useState([]);
    const [waitingAlert, setWaitingAlert] = useState(null);
    const [waitingNow, setWaitingNow] = useState(() => Date.now());
    // Task 9.1 — Mute all modal state (host & co-hosts only).
    const [muteAllModalOpen, setMuteAllModalOpen] = useState(false);
    const [muteAllPreventUnmute, setMuteAllPreventUnmute] = useState(false);
    // Task 9.2 — Incoming "Ask to unmute" prompt (participant chooses Unmute or Stay muted).
    const [unmutePrompt, setUnmutePrompt] = useState(null);
    // Task 9.3 — Incoming "Ask to start video" prompt (participant chooses Start video or Decline).
    const [startVideoPrompt, setStartVideoPrompt] = useState(null);
    const [openActionMenuId, setOpenActionMenuId] = useState(null);
    // Task 9.9 — Host leave choice modal (Leave meeting + optional new host, or End meeting for all).
    const [hostLeaveModalOpen, setHostLeaveModalOpen] = useState(false);
    const [selectedNewHostId, setSelectedNewHostId] = useState("");
    const [hostLeaveBusy, setHostLeaveBusy] = useState(false);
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

    const addSystemMessage = (text) => {
        const clean = String(text || "").trim();
        if (!clean) return;
        setMessages((prev) => [
            ...prev,
            { isSystem: true, data: clean, sentAt: Date.now() },
        ]);
    };

    // Task 12.6 — Batch join/leave notices so simultaneous arrivals/departures or rapid flapping are grouped.
    const presenceBatchRef = useRef({ joined: [], left: [], timer: null });
    const queuePresenceNotice = (kind, name) => {
        const displayName = String(name || "Someone").trim() || "Someone";
        const batch = presenceBatchRef.current;
        if (kind === "joined") {
            batch.joined.push(displayName);
        } else {
            batch.left.push(displayName);
        }
        if (!batch.timer) {
            batch.timer = setTimeout(() => {
                const joinedList = [...batch.joined];
                const leftList = [...batch.left];
                batch.joined = [];
                batch.left = [];
                batch.timer = null;

                if (joinedList.length === 1) {
                    const msg = `${joinedList[0]} joined`;
                    pushNotice(msg);
                    addSystemMessage(msg);
                } else if (joinedList.length > 1) {
                    const msg = `${joinedList.length} people joined`;
                    pushNotice(msg);
                    addSystemMessage(msg);
                }

                if (leftList.length === 1) {
                    const msg = `${leftList[0]} left`;
                    pushNotice(msg);
                    addSystemMessage(msg);
                } else if (leftList.length > 1) {
                    const msg = `${leftList.length} people left`;
                    pushNotice(msg);
                    addSystemMessage(msg);
                }
            }, 1000);
        }
    };

    var socketRef = useRef();
    let socketIdRef = useRef();

    let localVideoref = useRef();
    const waitingVideoRef = useRef(null);

    let [videoAvailable, setVideoAvailable] = useState(true);
    let [audioAvailable, setAudioAvailable] = useState(true);
    // Task 11.1 — Pre-join live camera preview toggle state.
    const [previewCameraOn, setPreviewCameraOn] = useState(false);
    const [previewCameraBusy, setPreviewCameraBusy] = useState(false);
    // Task 11.6 — Tracks whether initial pre-join device preview has finished loading.
    const [previewReady, setPreviewReady] = useState(false);
    // Task 11.8 — Camera/mic problem types ("denied" | "notfound" | "inuse" | "other" | "").
    const [cameraIssue, setCameraIssue] = useState("");
    const [micIssue, setMicIssue] = useState("");
    const [mediaInsecure] = useState(() => isInsecureMediaContext());
    const [retryingMedia, setRetryingMedia] = useState(false);
    // Task 11.2 — Pre-join microphone toggle and live level meter state.
    const [previewMicOn, setPreviewMicOn] = useState(false);
    const [previewMicBusy, setPreviewMicBusy] = useState(false);
    const [previewMicLevel, setPreviewMicLevel] = useState(0);
    const previewAudioStreamRef = useRef(null);
    const micMeterCtxRef = useRef(null);
    const micMeterRafRef = useRef(null);
    // Task 11.3 — Device selection, persistence, hot-plug updates, and fallback notice.
    const initialSavedDevices = useRef(loadSavedDevices()).current;
    const [cameras, setCameras] = useState([]);
    const [microphones, setMicrophones] = useState([]);
    const [speakers, setSpeakers] = useState([]);
    const [selectedCameraId, setSelectedCameraId] = useState(initialSavedDevices.cameraId);
    const [selectedMicId, setSelectedMicId] = useState(initialSavedDevices.micId);
    const [selectedSpeakerId, setSelectedSpeakerId] = useState(initialSavedDevices.speakerId);
    const [deviceNotice, setDeviceNotice] = useState("");
    // Task 11.4 — Test speaker playback state.
    const [testingSpeaker, setTestingSpeaker] = useState(false);
    const speakerSelectionSupported = isSpeakerSelectionSupported();
    const selectedCameraIdRef = useRef(selectedCameraId);
    selectedCameraIdRef.current = selectedCameraId;
    const selectedMicIdRef = useRef(selectedMicId);
    selectedMicIdRef.current = selectedMicId;
    const selectedSpeakerIdRef = useRef(selectedSpeakerId);
    selectedSpeakerIdRef.current = selectedSpeakerId;
    const previewCameraOnRef = useRef(previewCameraOn);
    previewCameraOnRef.current = previewCameraOn;
    const previewMicOnRef = useRef(previewMicOn);
    previewMicOnRef.current = previewMicOn;
    // Task 11.7 — Skip redundant getUserMedia when carrying pre-join tracks directly into the call.
    const skipNextGetUserMediaRef = useRef(false);
    const isMountedRef = useRef(true);
    let [video, setVideo] = useState(false);
    let [audio, setAudio] = useState(false);
    let [screen, setScreen] = useState(false);
    const mediaStateRef = useRef({ micOn: false, cameraOn: false, screenSharing: false });
    mediaStateRef.current = {
        micOn: Boolean(audio),
        cameraOn: Boolean(video),
        screenSharing: Boolean(screen),
    };
    const screenRef = useRef(false);
    screenRef.current = Boolean(screen);
    let [showModal, setModal] = useState(false);
    const showModalRef = useRef(showModal);
    showModalRef.current = showModal;
    let [screenAvailable, setScreenAvailable] = useState();
    let [messages, setMessages] = useState([])
    // Task 13.7 — Per-user toggle to show/hide system messages in chat (shown by default).
    const [showSystemMessages, setShowSystemMessages] = useState(true);
    let [message, setMessage] = useState("");
    let [chatError, setChatError] = useState("");
    let [sendingChat, setSendingChat] = useState(false);
    let [newMessages, setNewMessages] = useState(0);
    // Task 13.6 — Auto-scroll and "New messages" indicator when scrolled up.
    const chatScrollRef = useRef(null);
    const [isChatScrolledUp, setIsChatScrolledUp] = useState(false);
    const [hasUnseenScrolledMessages, setHasUnseenScrolledMessages] = useState(false);
    const isChatScrolledUpRef = useRef(false);
    isChatScrolledUpRef.current = isChatScrolledUp;
    // Task 13.8 — Queue of messages sent while reconnecting so none are lost or duplicated.
    const pendingChatQueueRef = useRef([]);
    let [askForUsername, setAskForUsername] = useState(true);
    let [meetingPassword, setMeetingPassword] = useState("");
    let [passwordError, setPasswordError] = useState("");
    // Task 10.5 — Passcode invite token from ?pwd=...; cleared if invalidated so the password field appears.
    const [activeInvitePasscode, setActiveInvitePasscode] = useState(invitePasscode);
    // Task 10.4 — Live countdown when wrong-password attempts are temporarily blocked.
    const [passwordBlockedUntil, setPasswordBlockedUntil] = useState(0);
    const [passwordNow, setPasswordNow] = useState(() => Date.now());

    useEffect(() => {
        if (!passwordBlockedUntil || passwordBlockedUntil <= Date.now()) return;
        setPasswordNow(Date.now());
        const id = setInterval(() => {
            const current = Date.now();
            setPasswordNow(current);
            if (current >= passwordBlockedUntil) {
                setPasswordBlockedUntil(0);
                clearInterval(id);
            }
        }, 1000);
        return () => clearInterval(id);
    }, [passwordBlockedUntil]);

    const passwordRemainingMs = Math.max(0, passwordBlockedUntil - passwordNow);
    const passwordCountdownMessage = passwordRemainingMs > 0
        ? `Too many attempts. Try again in ${Math.floor(Math.ceil(passwordRemainingMs / 1000) / 60)}:${String(Math.ceil(passwordRemainingMs / 1000) % 60).padStart(2, "0")}.`
        : "";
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
    const [nameError, setNameError] = useState("");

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
    const participantsRef = useRef(participants);
    participantsRef.current = participants;

    const stopMicLevelMeter = () => {
        if (micMeterRafRef.current) {
            cancelAnimationFrame(micMeterRafRef.current);
            micMeterRafRef.current = null;
        }
        if (micMeterCtxRef.current) {
            try {
                micMeterCtxRef.current.close();
            } catch {
                // ignore
            }
            micMeterCtxRef.current = null;
        }
        if (isMountedRef.current) {
            setPreviewMicLevel(0);
        }
    };

    const startMicLevelMeter = (stream) => {
        stopMicLevelMeter();
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx || !stream || stream.getAudioTracks().length === 0) return;
            const ctx = new AudioCtx();
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.75;
            source.connect(analyser);
            micMeterCtxRef.current = ctx;

            const data = new Uint8Array(analyser.fftSize);
            const tick = () => {
                if (!isMountedRef.current || !micMeterCtxRef.current) return;
                analyser.getByteTimeDomainData(data);
                let sumSquares = 0;
                for (let i = 0; i < data.length; i += 1) {
                    const normalized = (data[i] - 128) / 128;
                    sumSquares += normalized * normalized;
                }
                const rms = Math.sqrt(sumSquares / data.length);
                const level = Math.min(100, Math.round(rms * 280));
                setPreviewMicLevel(level);
                micMeterRafRef.current = requestAnimationFrame(tick);
            };
            micMeterRafRef.current = requestAnimationFrame(tick);
        } catch {
            // Ignore if AudioContext cannot start before user interaction.
        }
    };

    const stopPreviewAudio = () => {
        stopMicLevelMeter();
        try {
            previewAudioStreamRef.current?.getTracks().forEach((track) => track.stop());
        } catch {
            // ignore
        }
        previewAudioStreamRef.current = null;
    };

    const stopAllLocalPreviewTracks = () => {
        stopPreviewAudio();
        try {
            window.localStream?.getTracks().forEach((track) => track.stop());
        } catch {
            // ignore
        }
        try {
            if (localVideoref.current?.srcObject) {
                localVideoref.current.srcObject.getTracks().forEach((track) => track.stop());
                localVideoref.current.srcObject = null;
            }
        } catch {
            // ignore
        }
        window.localStream = null;
    };

    const persistDeviceSelection = (patch) => {
        const next = {
            cameraId: patch.cameraId !== undefined ? patch.cameraId : selectedCameraIdRef.current,
            micId: patch.micId !== undefined ? patch.micId : selectedMicIdRef.current,
            speakerId: patch.speakerId !== undefined ? patch.speakerId : selectedSpeakerIdRef.current,
        };
        saveDeviceChoices(next);
    };

    const requestVideoStream = async (deviceId) => {
        if (deviceId) {
            try {
                return {
                    stream: await navigator.mediaDevices.getUserMedia({
                        video: { deviceId: { exact: deviceId } },
                    }),
                    fellBack: false,
                };
            } catch (err) {
                if (err?.name !== "OverconstrainedError" && err?.name !== "NotFoundError") {
                    throw err;
                }
                const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                return { stream, fellBack: true };
            }
        }
        return {
            stream: await navigator.mediaDevices.getUserMedia({ video: true }),
            fellBack: false,
        };
    };

    const requestAudioStream = async (deviceId) => {
        if (deviceId) {
            try {
                return {
                    stream: await navigator.mediaDevices.getUserMedia({
                        audio: { deviceId: { exact: deviceId } },
                    }),
                    fellBack: false,
                };
            } catch (err) {
                if (err?.name !== "OverconstrainedError" && err?.name !== "NotFoundError") {
                    throw err;
                }
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                return { stream, fellBack: true };
            }
        }
        return {
            stream: await navigator.mediaDevices.getUserMedia({ audio: true }),
            fellBack: false,
        };
    };

    const applySpeakerToMediaElements = async (speakerId) => {
        if (!speakerSelectionSupported) return;
        const elements = document.querySelectorAll("video, audio");
        for (const el of elements) {
            if (el === localVideoref.current || el === waitingVideoRef.current) continue;
            if (typeof el.setSinkId === "function") {
                try {
                    await el.setSinkId(speakerId || "");
                } catch {
                    // Ignore if browser blocks setSinkId on an element.
                }
            }
        }
    };

    const refreshDevices = async ({ allowSwitch = false } = {}) => {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        try {
            const list = await navigator.mediaDevices.enumerateDevices();
            if (!isMountedRef.current) return;

            const nextCameras = list
                .filter((d) => d.kind === "videoinput" && d.deviceId)
                .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Camera ${idx + 1}` }));
            const nextMics = list
                .filter((d) => d.kind === "audioinput" && d.deviceId)
                .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${idx + 1}` }));
            const nextSpeakers = list
                .filter((d) => d.kind === "audiooutput" && d.deviceId)
                .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Speaker ${idx + 1}` }));

            setCameras(nextCameras);
            setMicrophones(nextMics);
            setSpeakers(nextSpeakers);

            const noticesFound = [];

            if (selectedCameraIdRef.current && !nextCameras.some((c) => c.deviceId === selectedCameraIdRef.current)) {
                const fallbackId = nextCameras[0]?.deviceId || "";
                selectedCameraIdRef.current = fallbackId;
                setSelectedCameraId(fallbackId);
                persistDeviceSelection({ cameraId: fallbackId });
                noticesFound.push("Previously selected camera is unavailable. Switched to default.");
                if (allowSwitch && previewCameraOnRef.current) {
                    handleSelectCamera(fallbackId, { silentNotice: true });
                }
            }

            if (selectedMicIdRef.current && !nextMics.some((m) => m.deviceId === selectedMicIdRef.current)) {
                const fallbackId = nextMics[0]?.deviceId || "";
                selectedMicIdRef.current = fallbackId;
                setSelectedMicId(fallbackId);
                persistDeviceSelection({ micId: fallbackId });
                noticesFound.push("Previously selected microphone is unavailable. Switched to default.");
                if (allowSwitch && previewMicOnRef.current) {
                    handleSelectMic(fallbackId, { silentNotice: true });
                }
            }

            if (
                speakerSelectionSupported &&
                selectedSpeakerIdRef.current &&
                !nextSpeakers.some((s) => s.deviceId === selectedSpeakerIdRef.current)
            ) {
                const fallbackId = nextSpeakers[0]?.deviceId || "";
                selectedSpeakerIdRef.current = fallbackId;
                setSelectedSpeakerId(fallbackId);
                persistDeviceSelection({ speakerId: fallbackId });
                noticesFound.push("Previously selected speaker is unavailable. Switched to default.");
                applySpeakerToMediaElements(fallbackId);
            }

            if (noticesFound.length > 0) {
                setDeviceNotice(noticesFound.join(" "));
            }
        } catch {
            // Ignore enumerateDevices errors.
        }
    };

    const handleSelectCamera = async (deviceId, { silentNotice = false } = {}) => {
        selectedCameraIdRef.current = deviceId;
        setSelectedCameraId(deviceId);
        persistDeviceSelection({ cameraId: deviceId });
        if (!silentNotice) setDeviceNotice("");

        if (!previewCameraOnRef.current || !navigator.mediaDevices?.getUserMedia) return;
        setPreviewCameraBusy(true);
        try {
            const { stream } = await requestVideoStream(deviceId);
            if (!isMountedRef.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            try {
                window.localStream?.getVideoTracks().forEach((track) => track.stop());
            } catch {
                // ignore
            }
            window.localStream = stream;
            if (localVideoref.current) {
                localVideoref.current.srcObject = stream;
            }
            setVideoAvailable(true);
            setPreviewCameraOn(true);
            setCameraIssue("");
        } catch (err) {
            setVideoAvailable(false);
            setPreviewCameraOn(false);
            setCameraIssue(classifyMediaError(err));
        } finally {
            if (isMountedRef.current) setPreviewCameraBusy(false);
        }
    };

    const handleSelectMic = async (deviceId, { silentNotice = false } = {}) => {
        selectedMicIdRef.current = deviceId;
        setSelectedMicId(deviceId);
        persistDeviceSelection({ micId: deviceId });
        if (!silentNotice) setDeviceNotice("");

        if (!previewMicOnRef.current || !navigator.mediaDevices?.getUserMedia) return;
        setPreviewMicBusy(true);
        try {
            const { stream } = await requestAudioStream(deviceId);
            if (!isMountedRef.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            stopPreviewAudio();
            previewAudioStreamRef.current = stream;
            setAudioAvailable(true);
            setPreviewMicOn(true);
            startMicLevelMeter(stream);
            setMicIssue("");
        } catch (err) {
            setAudioAvailable(false);
            setPreviewMicOn(false);
            setPreviewMicLevel(0);
            setMicIssue(classifyMediaError(err));
        } finally {
            if (isMountedRef.current) setPreviewMicBusy(false);
        }
    };

    const handleSelectSpeaker = (deviceId) => {
        selectedSpeakerIdRef.current = deviceId;
        setSelectedSpeakerId(deviceId);
        persistDeviceSelection({ speakerId: deviceId });
        setDeviceNotice("");
        applySpeakerToMediaElements(deviceId);
    };

    // Task 11.4 — Play a short test chime strictly through the selected speaker via setSinkId.
    const handleTestSpeaker = async () => {
        if (!speakerSelectionSupported || testingSpeaker) return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;

        setTestingSpeaker(true);
        let ctx = null;
        let audioEl = null;
        try {
            ctx = new AudioCtx();
            const dest = ctx.createMediaStreamDestination();
            audioEl = new Audio();
            audioEl.srcObject = dest.stream;
            if (typeof audioEl.setSinkId === "function") {
                await audioEl.setSinkId(selectedSpeakerIdRef.current || "");
            }
            await audioEl.play();

            const now = ctx.currentTime;
            const playTone = (freq, start, duration) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = "sine";
                osc.frequency.setValueAtTime(freq, start);
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
                osc.connect(gain);
                gain.connect(dest);
                osc.start(start);
                osc.stop(start + duration);
            };
            playTone(523.25, now, 0.18);
            playTone(659.25, now + 0.16, 0.24);

            await new Promise((resolve) => setTimeout(resolve, 500));
        } catch {
            // Ignore playback/sink errors if device is unavailable.
        } finally {
            try {
                if (audioEl) {
                    audioEl.pause();
                    audioEl.srcObject = null;
                }
            } catch {
                // ignore
            }
            try {
                await ctx?.close();
            } catch {
                // ignore
            }
            if (isMountedRef.current) {
                setTestingSpeaker(false);
            }
        }
    };

    useEffect(() => {
        isMountedRef.current = true;
        getPermissions();

        const handlePageHide = () => {
            stopAllLocalPreviewTracks();
        };
        const handleDeviceChange = () => {
            refreshDevices({ allowSwitch: true });
        };

        window.addEventListener("pagehide", handlePageHide);
        navigator.mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);

        return () => {
            isMountedRef.current = false;
            window.removeEventListener("pagehide", handlePageHide);
            navigator.mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
            stopAllLocalPreviewTracks();
        };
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
        if (isInsecureMediaContext()) {
            setVideoAvailable(false);
            setAudioAvailable(false);
            setPreviewCameraOn(false);
            setPreviewMicOn(false);
            setPreviewReady(true);
            return;
        }

        try {
            let videoStream = null;
            let audioStream = null;
            let hasVideo = false;
            let hasAudio = false;
            const fallbackMessages = [];

            try {
                const res = await requestVideoStream(selectedCameraIdRef.current);
                videoStream = res.stream;
                hasVideo = Boolean(videoStream && videoStream.getVideoTracks().length > 0);
                setCameraIssue(hasVideo ? "" : "notfound");
                if (res.fellBack) {
                    selectedCameraIdRef.current = "";
                    setSelectedCameraId("");
                    persistDeviceSelection({ cameraId: "" });
                    fallbackMessages.push("Previously selected camera is unavailable. Switched to default.");
                }
            } catch (err) {
                hasVideo = false;
                setCameraIssue(classifyMediaError(err));
            }

            if (!isMountedRef.current) {
                videoStream?.getTracks().forEach((track) => track.stop());
                return;
            }

            try {
                const res = await requestAudioStream(selectedMicIdRef.current);
                audioStream = res.stream;
                hasAudio = Boolean(audioStream && audioStream.getAudioTracks().length > 0);
                setMicIssue(hasAudio ? "" : "notfound");
                if (res.fellBack) {
                    selectedMicIdRef.current = "";
                    setSelectedMicId("");
                    persistDeviceSelection({ micId: "" });
                    fallbackMessages.push("Previously selected microphone is unavailable. Switched to default.");
                }
            } catch (err) {
                hasAudio = false;
                setMicIssue(classifyMediaError(err));
            }

            if (!isMountedRef.current) {
                videoStream?.getTracks().forEach((track) => track.stop());
                audioStream?.getTracks().forEach((track) => track.stop());
                return;
            }

            setVideoAvailable(hasVideo);
            setAudioAvailable(hasAudio);
            setScreenAvailable(Boolean(navigator.mediaDevices.getDisplayMedia));

            // Task 11.7 — Initial pre-join defaults: meeting entry rules first (for non-host/co-host),
            // then the user's profile preferences (joinCameraOff / joinMuted).
            const applyEntryRules = !isPrivileged;
            const startCameraOff =
                (applyEntryRules && Boolean(settingsRef.current.cameraOffOnEntry)) ||
                Boolean(userData?.meetingPreferences?.joinCameraOff);
            const startMicOff =
                (applyEntryRules && Boolean(settingsRef.current.muteOnEntry)) ||
                Boolean(userData?.meetingPreferences?.joinMuted);

            if (hasVideo && videoStream && !startCameraOff) {
                window.localStream = videoStream;
                if (localVideoref.current) {
                    localVideoref.current.srcObject = videoStream;
                }
                setPreviewCameraOn(true);
            } else {
                videoStream?.getTracks().forEach((track) => track.stop());
                setPreviewCameraOn(false);
            }

            if (hasAudio && audioStream && !startMicOff) {
                previewAudioStreamRef.current = audioStream;
                setPreviewMicOn(true);
                startMicLevelMeter(audioStream);
            } else {
                audioStream?.getTracks().forEach((track) => track.stop());
                setPreviewMicOn(false);
                setPreviewMicLevel(0);
            }

            if (fallbackMessages.length > 0) {
                setDeviceNotice(fallbackMessages.join(" "));
            }
            await refreshDevices({ allowSwitch: false });
        } finally {
            if (isMountedRef.current) {
                setPreviewReady(true);
            }
        }
    };

    // Task 11.1 — Toggle pre-join live camera preview immediately, stopping hardware tracks when off.
    const handleTogglePreviewCamera = async () => {
        if (previewCameraBusy) return;

        if (previewCameraOn) {
            try {
                window.localStream?.getVideoTracks().forEach((track) => track.stop());
            } catch {
                // ignore
            }
            if (localVideoref.current) {
                localVideoref.current.srcObject = null;
            }
            window.localStream = null;
            setPreviewCameraOn(false);
            return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
            setVideoAvailable(false);
            return;
        }

        setPreviewCameraBusy(true);
        try {
            const { stream } = await requestVideoStream(selectedCameraIdRef.current);
            if (!isMountedRef.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            try {
                window.localStream?.getVideoTracks().forEach((track) => track.stop());
            } catch {
                // ignore
            }
            window.localStream = stream;
            if (localVideoref.current) {
                localVideoref.current.srcObject = stream;
            }
            setVideoAvailable(true);
            setPreviewCameraOn(true);
            setCameraIssue("");
            refreshDevices({ allowSwitch: false });
        } catch (err) {
            setVideoAvailable(false);
            setPreviewCameraOn(false);
            setCameraIssue(classifyMediaError(err));
        } finally {
            if (isMountedRef.current) {
                setPreviewCameraBusy(false);
            }
        }
    };

    // Task 11.2 — Toggle pre-join microphone and live level meter (works even with no camera).
    const handleTogglePreviewMic = async () => {
        if (previewMicBusy) return;

        if (previewMicOn) {
            stopPreviewAudio();
            setPreviewMicOn(false);
            return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
            setAudioAvailable(false);
            return;
        }

        setPreviewMicBusy(true);
        try {
            const { stream } = await requestAudioStream(selectedMicIdRef.current);
            if (!isMountedRef.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            stopPreviewAudio();
            previewAudioStreamRef.current = stream;
            setAudioAvailable(true);
            setPreviewMicOn(true);
            startMicLevelMeter(stream);
            setMicIssue("");
            refreshDevices({ allowSwitch: false });
        } catch (err) {
            setAudioAvailable(false);
            setPreviewMicOn(false);
            setPreviewMicLevel(0);
            setMicIssue(classifyMediaError(err));
        } finally {
            if (isMountedRef.current) {
                setPreviewMicBusy(false);
            }
        }
    };

    // Task 11.8 — Re-request camera and microphone after the user fixes a permission/device problem.
    const handleRetryMedia = async () => {
        if (retryingMedia) return;
        setRetryingMedia(true);
        stopAllLocalPreviewTracks();
        setPreviewCameraOn(false);
        setPreviewMicOn(false);
        setDeviceNotice("");
        try {
            await getPermissions();
        } finally {
            if (isMountedRef.current) setRetryingMedia(false);
        }
    };

    useEffect(() => {
        if (video !== undefined && audio !== undefined && !screenRef.current) {
            if (skipNextGetUserMediaRef.current) {
                skipNextGetUserMediaRef.current = false;
                return;
            }
            getUserMedia();
            console.log("SET STATE HAS ", video, audio);
        }
    }, [video, audio])

    // Attach carried-over stream once the in-call local <video> mounts.
    useEffect(() => {
        if (!askForUsername && localVideoref.current && window.localStream) {
            localVideoref.current.srcObject = window.localStream;
        }
    }, [askForUsername]);

    // Task 12.1 — Broadcast live mic, camera, and screen-share status whenever they change.
    useEffect(() => {
        if (askForUsername || !socketRef.current?.connected) return;
        socketRef.current.emit("media-status-update", {
            micOn: Boolean(audio),
            cameraOn: Boolean(video),
            screenSharing: Boolean(screen),
        });
    }, [audio, video, screen, askForUsername]);

    let getMedia = () => {
        // Task 11.7 — Carry pre-join tracks and on/off choices directly into the call
        // with no second getUserMedia permission prompt (supports audio-only, video-only, listen-only).
        stopMicLevelMeter();

        const wantVideo = Boolean(videoAvailable && previewCameraOnRef.current);
        const wantAudio = Boolean(audioAvailable && previewMicOnRef.current);

        const carriedTracks = [];
        if (wantVideo && window.localStream) {
            carriedTracks.push(...window.localStream.getVideoTracks().filter((t) => t.readyState === "live"));
        } else {
            try {
                window.localStream?.getVideoTracks().forEach((t) => t.stop());
            } catch {
                // ignore
            }
        }

        if (wantAudio && previewAudioStreamRef.current) {
            carriedTracks.push(...previewAudioStreamRef.current.getAudioTracks().filter((t) => t.readyState === "live"));
            previewAudioStreamRef.current = null;
        } else {
            stopPreviewAudio();
        }

        if (carriedTracks.length > 0) {
            window.localStream = new MediaStream(carriedTracks);
        } else {
            // Listen-only mode: silent/black placeholder stream so peer connections still work cleanly.
            window.localStream = new MediaStream([black(), silence()]);
        }

        if (localVideoref.current) {
            localVideoref.current.srcObject = window.localStream;
        }

        mediaStateRef.current = {
            micOn: wantAudio,
            cameraOn: wantVideo,
            screenSharing: false,
        };
        skipNextGetUserMediaRef.current = true;
        setVideo(wantVideo);
        setAudio(wantAudio);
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
            const videoConstraint = video && videoAvailable
                ? (selectedCameraIdRef.current ? { deviceId: { exact: selectedCameraIdRef.current } } : true)
                : false;
            const audioConstraint = audio && audioAvailable
                ? (selectedMicIdRef.current ? { deviceId: { exact: selectedMicIdRef.current } } : true)
                : false;

            navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: audioConstraint })
                .then(getUserMediaSuccess)
                .catch(() =>
                    navigator.mediaDevices.getUserMedia({
                        video: Boolean(video && videoAvailable),
                        audio: Boolean(audio && audioAvailable),
                    }).then(getUserMediaSuccess)
                )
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

        // Task 9.1 — Host/co-host muted this participant (or Mute all).
        socketRef.current.on('force-muted', (payload) => {
            applyForceMuteRef.current?.(payload)
        })

        // Task 9.2 — Host/co-host asked this participant to unmute (never forces mic on).
        socketRef.current.on('unmute-requested', (payload) => {
            setUnmutePrompt(payload || { message: "The host would like you to unmute." })
        })

        // Task 9.3 — Host/co-host stopped this participant's video.
        socketRef.current.on('force-video-stopped', (payload) => {
            applyForceStopVideoRef.current?.(payload)
        })

        // Task 9.3 — Host/co-host asked this participant to start video (never forces camera on).
        socketRef.current.on('start-video-requested', (payload) => {
            setStartVideoPrompt(payload || { message: "The host would like you to start your video." })
        })

        // Task 9.4 — Participant was removed by host/co-host; stop media & show removed screen immediately.
        socketRef.current.on('participant-removed', (payload) => {
            clearReconnectTimer()
            hasJoinedRef.current = false
            setReconnecting(false)
            setConnectionLost(false)
            closeAllPeerConnections()
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch (e) { }
            try {
                localVideoref.current?.srcObject?.getTracks().forEach(track => track.stop())
            } catch (e) { }
            try {
                socketRef.current?.disconnect()
            } catch (e) { }
            onJoinRejectedRef.current?.({
                code: payload?.code || "REMOVED",
                message: payload?.message || "You were removed by the host.",
            })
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
            setReconnecting(false)
            setConnectionLost(false)
            closeAllPeerConnections()
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch (e) { }
            try {
                let tracks = localVideoref.current?.srcObject?.getTracks() || []
                tracks.forEach(track => track.stop())
            } catch (e) { }
            try {
                socketRef.current?.disconnect()
            } catch (e) { }
            onJoinRejectedRef.current?.({
                code: "MEETING_ENDED",
                message: "The host ended the meeting.",
            })
        })

        socketRef.current.on('join-rejected', (payload) => {
            clearReconnectTimer()
            setReconnecting(false)
            if (payload?.code === "INVITE_PASSCODE_INVALID") {
                setWaitingMessage("")
                setActiveInvitePasscode("")
                setPasswordError(payload.message || "This invite link is no longer valid. Ask the host for the new password.")
                setAskForUsername(true)
                return
            }
            if (payload?.code === "PASSWORD_REQUIRED" || payload?.code === "INCORRECT_PASSWORD") {
                setWaitingMessage("")
                setPasswordError(payload.message || "Incorrect password.")
                setAskForUsername(true)
                return
            }
            if (payload?.code === "PASSWORD_RATE_LIMITED") {
                setWaitingMessage("")
                setPasswordError("")
                setPasswordBlockedUntil(Date.now() + (payload.retryAfterMs || 10 * 60 * 1000))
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
                { password: meetingPassword, invitePasscode: activeInvitePasscode },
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

        // Task 13.8 — Receive the latest 200 messages when joining late or reconnecting.
        socketRef.current.on('chat-history', (history) => {
            if (!Array.isArray(history) || history.length === 0) return;
            setMessages((prev) => {
                const existingIds = new Set(prev.map((m) => m.id).filter(Boolean));
                const incoming = history
                    .slice(-MAX_CHAT_HISTORY)
                    .map((h) => ({
                        id: h.id || `${h.sentAt || Date.now()}-${h.sender}-${h.data?.slice(0, 12)}`,
                        isSystem: false,
                        sender: h.sender,
                        data: h.data,
                        socketIdSender: h["socket-id-sender"],
                        sentAt: h.sentAt || Date.now(),
                        deliveryStatus: "sent",
                    }))
                    .filter((m) => !existingIds.has(m.id));
                const merged = [...prev, ...incoming];
                return merged.slice(-MAX_CHAT_HISTORY);
            });
        })

        socketRef.current.on('user-left', (id) => {
            const departingName = participantsRef.current[id];
            if (id !== socketIdRef.current && departingName) {
                queuePresenceNotice("left", departingName);
            }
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
            setParticipantMediaStatus((prev) => {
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
                { password: meetingPassword, invitePasscode: activeInvitePasscode },
                isReconnect
            )
        })

        socketRef.current.on('media-status-updated', ({ socketId, status } = {}) => {
            if (!socketId || !status) return;
            setParticipantMediaStatus((prev) => ({ ...prev, [socketId]: status }));
        });

        socketRef.current.on('user-joined', (id, clients, allParticipants, allRoles, allGuestFlags, allMediaStatus, allAvatars) => {
                if (allGuestFlags) {
                    setGuestFlags(allGuestFlags)
                }
                if (allMediaStatus) {
                    setParticipantMediaStatus((prev) => ({ ...prev, ...allMediaStatus }))
                }
                if (allAvatars) {
                    setParticipantAvatars((prev) => ({ ...prev, ...allAvatars }))
                }
                // NEW: Update participants with all current names
                console.log("Received participants:", allParticipants)
                if (allParticipants) {
                    setParticipants((prev) => ({ ...prev, ...allParticipants }))
                }
                if (allRoles) {
                    setParticipantRoles(allRoles)
                }
                if (id === socketIdRef.current) {
                    socketRef.current.emit("media-status-update", mediaStateRef.current);
                } else {
                    const joinedName = allParticipants?.[id];
                    if (joinedName) {
                        queuePresenceNotice("joined", joinedName);
                    }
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

    // Task 9.1 — Host/co-host mutes a single participant.
    const handleMuteParticipant = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        socketRef.current.emit("mute-participant", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
            }
        });
    };

    // Task 9.2 — Host/co-host invites a participant to unmute (microphones are never forced on).
    const handleAskToUnmute = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "participant";
        socketRef.current.emit("ask-to-unmute", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
                return;
            }
            pushNotice(`Asked ${name} to unmute.`);
        });
    };

    // Task 9.2 — Participant explicitly chooses to unmute from the host's prompt.
    const handleAcceptUnmutePrompt = () => {
        setUnmutePrompt(null);
        if (!audioAvailable) {
            pushNotice("No microphone available.");
            return;
        }
        setAudio(true);
    };

    const handleDeclineUnmutePrompt = () => {
        setUnmutePrompt(null);
    };

    // Task 9.1 — Host/co-host mutes everyone except host & co-hosts, optionally disabling self-unmute.
    const handleMuteAll = () => {
        if (!isPrivileged || !socketRef.current) return;
        const disableSelfUnmute = muteAllPreventUnmute;
        setMuteAllModalOpen(false);
        setMuteAllPreventUnmute(false);
        socketRef.current.emit("mute-all", { disableSelfUnmute }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
                return;
            }
            pushNotice(
                res.mutedCount > 0
                    ? `Muted ${res.mutedCount === 1 ? "1 participant" : `${res.mutedCount} participants`}.`
                    : "No participants to mute."
            );
        });
    };

    // Task 9.1 — Apply an incoming mute from host/co-host immediately, including screen-share audio.
    const applyForceMute = (payload) => {
        pushNotice(payload?.message || "The host muted you.");

        const silenceAudioTracks = (stream) => {
            if (!stream?.getAudioTracks) return;
            stream.getAudioTracks().forEach((track) => {
                try {
                    track.enabled = false;
                    // Stopping screen-share audio tracks silences shared tab/system audio while keeping video live.
                    if (screenRef.current || payload?.muteScreenShareAudio) {
                        track.stop();
                    }
                } catch (e) { }
            });
        };

        silenceAudioTracks(window.localStream);
        if (localVideoref.current?.srcObject && localVideoref.current.srcObject !== window.localStream) {
            silenceAudioTracks(localVideoref.current.srcObject);
        }

        setAudio(false);
    };

    const applyForceMuteRef = useRef(applyForceMute);
    applyForceMuteRef.current = applyForceMute;

    // Task 9.3 — Host/co-host stops a participant's camera.
    const handleStopVideo = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        socketRef.current.emit("stop-video", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
            }
        });
    };

    // Task 9.3 — Host/co-host invites a participant to turn their camera on (never forced).
    const handleAskToStartVideo = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "participant";
        socketRef.current.emit("ask-to-start-video", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
                return;
            }
            pushNotice(`Asked ${name} to start video.`);
        });
    };

    const handleAcceptStartVideoPrompt = () => {
        setStartVideoPrompt(null);
        if (!videoAvailable) {
            pushNotice("No camera available.");
            return;
        }
        setVideo(true);
    };

    const handleDeclineStartVideoPrompt = () => {
        setStartVideoPrompt(null);
    };

    // Task 9.3 — Apply an incoming stop-video command from host/co-host immediately.
    const applyForceStopVideo = (payload) => {
        pushNotice(payload?.message || "The host stopped your video.");

        if (!screenRef.current) {
            const stopVideoTracks = (stream) => {
                if (!stream?.getVideoTracks) return;
                stream.getVideoTracks().forEach((track) => {
                    try {
                        track.enabled = false;
                        track.stop();
                    } catch (e) { }
                });
            };
            stopVideoTracks(window.localStream);
            if (localVideoref.current?.srcObject && localVideoref.current.srcObject !== window.localStream) {
                stopVideoTracks(localVideoref.current.srcObject);
            }
        }

        setVideo(false);
    };

    const applyForceStopVideoRef = useRef(applyForceStopVideo);
    applyForceStopVideoRef.current = applyForceStopVideo;

    // Task 9.4 — Host/co-host removes a participant after confirmation.
    const handleRemoveParticipant = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "this participant";
        if (!window.confirm(`Remove ${name} from this meeting?`)) return;
        socketRef.current.emit("remove-participant", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
                return;
            }
            pushNotice(`Removed ${name} from the meeting.`);
        });
    };

    // Task 9.5 — Host/co-host permanently bans a participant from this meeting code.
    const handleBanParticipant = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "this participant";
        if (!window.confirm(`Ban ${name} from this meeting? They will be removed and permanently blocked from rejoining.`)) return;
        socketRef.current.emit("ban-participant", { targetSocketId }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "You don't have permission to do that.");
                return;
            }
            pushNotice(`Banned ${name} from the meeting.`);
        });
    };

    // Task 9.8 — Host/co-host renames a participant in the meeting.
    const handleRenameParticipant = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const currentName = participants[targetSocketId] || "";
        const next = window.prompt("Enter new display name:", currentName);
        if (next === null) return;
        const trimmed = next.trim();
        if (!trimmed) {
            pushNotice("Display name cannot be blank.");
            return;
        }
        socketRef.current.emit("rename-participant", { targetSocketId, newName: trimmed }, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || "Could not rename participant.");
                return;
            }
            pushNotice(`Renamed participant to ${res.displayName}.`);
        });
    };

    // Task 9.6 — One-click Lock / Unlock meeting toggle for host and co-hosts.
    // Task 10.6 — One-click "Copy invite" with title, link, code, and password/passcode link when set.
    const handleCopyMeetingInvite = async () => {
        let password = null;
        let passcodeLink = null;
        if (isPrivileged && hasMeetingPassword) {
            try {
                const data = await getMeetingPassword(meetingCode);
                password = data?.password || null;
                passcodeLink = data?.passcodeLink || null;
            } catch {
                // Fall back to copying without password if fetch fails.
            }
        }
        const inviteText = formatMeetingInvite({
            title: initialPreview?.title || "LoopTalk Meeting",
            code: meetingCode,
            password,
            passcodeLink,
        });
        try {
            await navigator.clipboard.writeText(inviteText);
            pushNotice("Invite copied to clipboard.");
        } catch {
            pushNotice("Could not copy the invite.");
        }
    };

    // Task 9.10 — Host tools menu: Lock and participant permission toggles share one live-saving handler.
    const [hostToolsOpen, setHostToolsOpen] = useState(false);
    const [savingSettingKey, setSavingSettingKey] = useState(null);
    const handleToggleMeetingSetting = async (key) => {
        if (!isPrivileged || savingSettingKey) return;
        const defaultOn = key !== "isLocked";
        const currentValue = meetingSettings[key] === undefined ? defaultOn : Boolean(meetingSettings[key]);
        setSavingSettingKey(key);
        try {
            const data = await updateMeetingSettings(meetingCode, {
                settings: { [key]: !currentValue },
            });
            if (data?.meeting?.settings) {
                setMeetingSettings(data.meeting.settings);
            }
        } catch (err) {
            if (!err?.sessionEnded) {
                pushNotice(err?.response?.data?.message || "Could not update meeting settings.");
            }
        } finally {
            setSavingSettingKey(null);
        }
    };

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
        ;(payload.notices || []).forEach((notice) => {
            pushNotice(notice);
            addSystemMessage(notice);
        })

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

    const performLeaveCall = () => {
        clearReconnectTimer();
        hasJoinedRef.current = false;
        closeAllPeerConnections();
        try {
            socketRef.current?.emit("leave-call")
            socketRef.current?.disconnect()
        } catch (e) { }
        try {
            window.localStream?.getTracks().forEach(track => track.stop())
        } catch (e) { }
        try {
            let tracks = localVideoref.current?.srcObject?.getTracks() || []
            tracks.forEach(track => track.stop())
        } catch (e) { }
        window.location.href = "/home"
    }

    // Task 9.9 — Host gets a Leave vs. End-for-all choice; everyone else leaves right away.
    let handleEndCall = () => {
        if (isHost && hasJoinedRef.current) {
            setSelectedNewHostId("");
            setHostLeaveModalOpen(true);
            return;
        }
        performLeaveCall();
    }

    const handleHostLeaveOnly = () => {
        if (hostLeaveBusy) return;
        if (selectedNewHostId && socketRef.current) {
            setHostLeaveBusy(true);
            socketRef.current.emit("transfer-host", { targetSocketId: selectedNewHostId }, (res) => {
                setHostLeaveBusy(false);
                if (!res?.ok) {
                    pushNotice(res?.message || "Could not transfer hosting.");
                    return;
                }
                setHostLeaveModalOpen(false);
                performLeaveCall();
            });
            return;
        }
        setHostLeaveModalOpen(false);
        performLeaveCall();
    };

    const handleEndMeetingForAll = async () => {
        if (!isHost || hostLeaveBusy) return;
        if (!window.confirm("End the meeting for everyone?")) return;
        setHostLeaveBusy(true);
        try {
            await endMeeting(meetingCode);
            setHostLeaveModalOpen(false);
            clearReconnectTimer();
            hasJoinedRef.current = false;
            closeAllPeerConnections();
            try {
                window.localStream?.getTracks().forEach(track => track.stop());
            } catch (e) { }
            try {
                localVideoref.current?.srcObject?.getTracks().forEach(track => track.stop());
            } catch (e) { }
            try {
                socketRef.current?.disconnect();
            } catch (e) { }
            onJoinRejectedRef.current?.({
                code: "MEETING_ENDED",
                message: "The host ended the meeting.",
            });
        } catch (err) {
            pushNotice(err?.response?.data?.message || "Could not end the meeting.");
        } finally {
            setHostLeaveBusy(false);
        }
    };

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

    const scrollChatToBottom = () => {
        const el = chatScrollRef.current;
        if (el) {
            el.scrollTop = el.scrollHeight;
        }
        setIsChatScrolledUp(false);
        setHasUnseenScrolledMessages(false);
    };

    const handleChatScroll = () => {
        const el = chatScrollRef.current;
        if (!el) return;
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distanceFromBottom <= 36) {
            setIsChatScrolledUp(false);
            setHasUnseenScrolledMessages(false);
        } else {
            setIsChatScrolledUp(true);
        }
    };

    useEffect(() => {
        if (showModal) {
            setNewMessages(0);
            requestAnimationFrame(() => scrollChatToBottom());
        }
    }, [showModal]);

    useEffect(() => {
        if (!showModal) return;
        if (!isChatScrolledUpRef.current) {
            requestAnimationFrame(() => scrollChatToBottom());
        }
    }, [messages.length, showModal]);

    const addMessage = (data, sender, socketIdSender, sentAt, msgId) => {
        const id = msgId || `${sentAt || Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setMessages((prevMessages) => {
            const existingIdx = prevMessages.findIndex((m) => m.id && m.id === id);
            const confirmed = {
                id,
                isSystem: false,
                sender,
                data,
                socketIdSender,
                sentAt: sentAt || Date.now(),
                deliveryStatus: "sent",
            };
            if (existingIdx !== -1) {
                const next = [...prevMessages];
                next[existingIdx] = confirmed;
                return next;
            }
            const next = [...prevMessages, confirmed];
            return next.length > MAX_CHAT_HISTORY ? next.slice(-MAX_CHAT_HISTORY) : next;
        });
        if (socketIdSender !== socketIdRef.current) {
            if (!showModalRef.current) {
                setNewMessages((prevNewMessages) => prevNewMessages + 1);
            } else if (isChatScrolledUpRef.current) {
                setHasUnseenScrolledMessages(true);
            }
        }
    };

    const deliverChatMessage = (msgId, trimmedText) => {
        if (!socketRef.current?.connected) {
            setMessages((prev) =>
                prev.map((m) => (m.id === msgId ? { ...m, deliveryStatus: "failed" } : m))
            );
            return;
        }
        let settled = false;
        const timeoutId = setTimeout(() => {
            if (settled) return;
            settled = true;
            setMessages((prev) =>
                prev.map((m) => (m.id === msgId && m.deliveryStatus === "pending" ? { ...m, deliveryStatus: "failed" } : m))
            );
        }, 8000);

        socketRef.current.emit('chat-message', trimmedText, username, msgId, (res) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            setSendingChat(false);
            if (res?.ok) {
                setMessages((prev) =>
                    prev.map((m) => (m.id === msgId ? { ...m, deliveryStatus: "sent" } : m))
                );
            } else {
                setMessages((prev) =>
                    prev.map((m) => (m.id === msgId ? { ...m, deliveryStatus: "failed" } : m))
                );
                if (res?.message) {
                    setChatError(res.message);
                }
            }
        });
    };

    // Task 13.8 — Automatically flush queued messages once the connection is back.
    useEffect(() => {
        if (reconnecting || askForUsername || !socketRef.current?.connected) return;
        if (pendingChatQueueRef.current.length === 0) return;
        const queued = [...pendingChatQueueRef.current];
        pendingChatQueueRef.current = [];
        queued.forEach(({ id, data }) => deliverChatMessage(id, data));
    }, [reconnecting, askForUsername]);

    const handleRetryMessage = (msgId) => {
        const target = messages.find((m) => m.id === msgId && m.deliveryStatus === "failed");
        if (!target) return;
        setChatError("");
        setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, deliveryStatus: "pending" } : m))
        );
        if (!socketRef.current?.connected || reconnecting) {
            if (!pendingChatQueueRef.current.some((q) => q.id === msgId)) {
                pendingChatQueueRef.current.push({ id: msgId, data: target.data });
            }
            return;
        }
        deliverChatMessage(msgId, target.data);
    };

    let sendMessage = () => {
        const trimmed = message.trim();
        if (!canChat || !trimmed || sendingChat || !socketRef.current) return;
        if (trimmed.length > MAX_CHAT_LENGTH) {
            setChatError(`Message must be at most ${MAX_CHAT_LENGTH.toLocaleString()} characters.`);
            return;
        }
        setChatError("");
        const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        // If reconnecting or temporarily disconnected, queue locally and send automatically on reconnect.
        if (reconnecting || !socketRef.current.connected) {
            setMessage("");
            setMessages((prev) => {
                const next = [
                    ...prev,
                    {
                        id: msgId,
                        isSystem: false,
                        sender: username,
                        data: trimmed,
                        socketIdSender: socketIdRef.current,
                        sentAt: Date.now(),
                        deliveryStatus: "pending",
                    },
                ];
                return next.length > MAX_CHAT_HISTORY ? next.slice(-MAX_CHAT_HISTORY) : next;
            });
            pendingChatQueueRef.current.push({ id: msgId, data: trimmed });
            return;
        }

        setSendingChat(true);
        setMessage("");
        setMessages((prev) => {
            const next = [
                ...prev,
                {
                    id: msgId,
                    isSystem: false,
                    sender: username,
                    data: trimmed,
                    socketIdSender: socketIdRef.current,
                    sentAt: Date.now(),
                    deliveryStatus: "pending",
                },
            ];
            return next.length > MAX_CHAT_HISTORY ? next.slice(-MAX_CHAT_HISTORY) : next;
        });
        deliverChatMessage(msgId, trimmed);
    }

let connect = () => {
    if (!previewReady || mediaInsecure) return;
    const displayNameError = validateDisplayName(username, Boolean(guest));
    if (displayNameError) {
        setNameError(displayNameError);
        return;
    }
    setNameError("");
    const trimmedName = username.trim();
    if (trimmedName !== username) {
        setUsername(trimmedName);
    }

    if (hasMeetingPassword && !isPrivileged && passwordRemainingMs > 0) {
        return;
    }
    if (hasMeetingPassword && !isPrivileged && !activeInvitePasscode && !meetingPassword.trim()) {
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
                <div className="flex flex-col items-center justify-center min-h-screen px-4 py-8">
                    <div className="w-full max-w-5xl space-y-6">
                        <div className="flex items-center justify-center gap-3">
                            <div className="w-10 h-10 rounded-lg bg-emerald-600 flex items-center justify-center">
                                <Video className="w-5 h-5 text-white" />
                            </div>
                            <h2 className="text-xl font-semibold text-white">Loop Talk</h2>
                        </div>

                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-8 grid gap-6 md:gap-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                            <div className="md:order-2 flex flex-col justify-center space-y-5 min-w-0">
                            <div className="space-y-3 text-center md:text-left">
                                <div className="space-y-1">
                                    <h2 className="text-2xl font-bold text-white truncate">
                                        {initialPreview?.title || "Ready to join?"}
                                    </h2>
                                    <div className="flex items-center justify-center md:justify-start gap-2 text-xs text-slate-400">
                                        {initialPreview?.host?.avatar ? (
                                            <img
                                                src={initialPreview.host.avatar}
                                                alt={initialPreview.host.name}
                                                className="w-5 h-5 rounded-full object-cover border border-slate-700 shrink-0"
                                            />
                                        ) : (
                                            <span className="w-5 h-5 rounded-full bg-emerald-600/80 text-white text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
                                                {initialsOf(initialPreview?.host?.name || "H")}
                                            </span>
                                        )}
                                        <span className="truncate">
                                            Hosted by {initialPreview?.host?.name || "Deleted user"}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-center md:justify-start gap-2.5">
                                    {Array.isArray(initialPreview?.participants) && initialPreview.participants.length > 0 && (
                                        <div className="flex -space-x-2 shrink-0">
                                            {initialPreview.participants.slice(0, 5).map((p, idx) => (
                                                p.avatar ? (
                                                    <img
                                                        key={`${p.name}-${idx}`}
                                                        src={p.avatar}
                                                        alt={p.name}
                                                        title={p.name}
                                                        className="w-7 h-7 rounded-full object-cover border-2 border-slate-900"
                                                    />
                                                ) : (
                                                    <span
                                                        key={`${p.name}-${idx}`}
                                                        title={p.name}
                                                        className="w-7 h-7 rounded-full bg-slate-700 border-2 border-slate-900 text-[10px] font-semibold text-white inline-flex items-center justify-center"
                                                    >
                                                        {initialsOf(p.name)}
                                                    </span>
                                                )
                                            ))}
                                            {(initialPreview?.participantCount || 0) > 5 && (
                                                <span className="w-7 h-7 rounded-full bg-slate-800 border-2 border-slate-900 text-[10px] font-semibold text-slate-300 inline-flex items-center justify-center">
                                                    +{(initialPreview.participantCount || 0) - 5}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    <span className="text-xs text-slate-300">
                                        {!initialPreview?.participantCount
                                            ? "No one else is in this meeting yet"
                                            : initialPreview.participantCount === 1
                                                ? "1 person is in this meeting"
                                                : `${initialPreview.participantCount} people are in this meeting`}
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 text-[11px]">
                                    {initialPreview?.hasPassword && (
                                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30">
                                            Password required
                                        </span>
                                    )}
                                    {initialPreview?.waitingRoom && (
                                        <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-200 border border-sky-500/30">
                                            Waiting room on
                                        </span>
                                    )}
                                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                                        {initialPreview?.allowGuests === false ? "Sign-in required" : "Guests allowed"}
                                    </span>
                                </div>
                            </div>
                            
                            <div className="space-y-4">
                                <div>
                                    <label htmlFor="prejoin-display-name" className="block text-sm font-medium text-slate-300 mb-2">
                                        {guest ? "Joining as guest" : "Display name"}
                                    </label>
                                    <input
                                        id="prejoin-display-name"
                                        type="text"
                                        value={username}
                                        maxLength={30}
                                        onChange={(e) => {
                                            setUsername(e.target.value);
                                            if (nameError) setNameError("");
                                        }}
                                        readOnly={Boolean(guest) || !canRename}
                                        placeholder="Enter your name"
                                        className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition read-only:opacity-70 read-only:cursor-not-allowed"
                                        onKeyDown={(e) => e.key === 'Enter' && connect()}
                                    />
                                    {nameError && (
                                        <p role="alert" className="mt-1.5 text-xs text-red-400">
                                            {nameError}
                                        </p>
                                    )}
                                    {!guest && !canRename && (
                                        <p className="mt-1.5 text-xs text-slate-400">
                                            The host has disabled renaming.
                                        </p>
                                    )}
                                </div>

                                {hasMeetingPassword && !isPrivileged && !activeInvitePasscode && (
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
                                        {(passwordCountdownMessage || passwordError) && (
                                            <p role="alert" className="mt-1.5 text-xs text-red-400">
                                                {passwordCountdownMessage || passwordError}
                                            </p>
                                        )}
                                    </div>
                                )}

                                <button
                                    type="button"
                                    onClick={connect}
                                    disabled={
                                        mediaInsecure ||
                                        !previewReady ||
                                        !username.trim() ||
                                        (hasMeetingPassword && !isPrivileged && !activeInvitePasscode && !meetingPassword.trim()) ||
                                        (hasMeetingPassword && !isPrivileged && passwordRemainingMs > 0)
                                    }
                                    className="w-full px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium transition flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <Video className="w-5 h-5" />
                                    {!previewReady
                                        ? "Preparing preview..."
                                        : meetingSettings.waitingRoom && !isPrivileged
                                            ? "Ask to join"
                                            : "Join now"}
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

                                <div className="pt-1 text-center">
                                    <Link
                                        to="/home"
                                        onClick={stopAllLocalPreviewTracks}
                                        className="inline-flex items-center justify-center text-xs font-medium text-slate-400 hover:text-white transition"
                                    >
                                        Back to Home
                                    </Link>
                                </div>
                            </div>
                            </div>

                            <div className="md:order-1 space-y-4 min-w-0">
                            <div className="relative rounded-xl overflow-hidden bg-slate-800 border border-slate-700 aspect-video">
                                <video 
                                    ref={localVideoref} 
                                    autoPlay 
                                    muted
                                    playsInline
                                    className={`w-full h-full object-cover -scale-x-100 ${previewCameraOn ? "" : "hidden"}`}
                                />
                                {!previewCameraOn && (
                                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-800 text-slate-300">
                                        <div className="w-20 h-20 rounded-full bg-slate-700 border border-slate-600 flex items-center justify-center text-2xl font-semibold text-white">
                                            {initialsOf(username || userData?.name)}
                                        </div>
                                        <span className="text-xs text-slate-400">
                                            {videoAvailable ? "Camera is off" : "Camera unavailable"}
                                        </span>
                                    </div>
                                )}
                                <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700">
                                    <div className={`w-2 h-2 rounded-full ${previewCameraOn ? "bg-emerald-400 animate-pulse" : "bg-slate-500"}`}></div>
                                    <span className="text-xs text-white font-medium">
                                        {previewCameraOn ? "Preview" : "Camera off"}
                                    </span>
                                </div>
                                <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-2 px-3">
                                    <button
                                        type="button"
                                        onClick={handleTogglePreviewMic}
                                        disabled={previewMicBusy}
                                        aria-label={previewMicOn ? "Mute microphone" : "Unmute microphone"}
                                        aria-pressed={previewMicOn}
                                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-full text-xs leading-none font-medium border backdrop-blur-sm transition cursor-pointer disabled:opacity-60 ${
                                            previewMicOn
                                                ? "bg-slate-900/90 hover:bg-slate-800 text-white border-slate-700"
                                                : "bg-red-600 hover:bg-red-700 text-white border-red-500"
                                        }`}
                                    >
                                        {previewMicOn ? (
                                            <>
                                                <Mic className="w-4 h-4" />
                                                Mic on
                                            </>
                                        ) : (
                                            <>
                                                <MicOff className="w-4 h-4" />
                                                Muted
                                            </>
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleTogglePreviewCamera}
                                        disabled={previewCameraBusy}
                                        aria-label={previewCameraOn ? "Turn camera off" : "Turn camera on"}
                                        aria-pressed={previewCameraOn}
                                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-full text-xs leading-none font-medium border backdrop-blur-sm transition cursor-pointer disabled:opacity-60 ${
                                            previewCameraOn
                                                ? "bg-slate-900/90 hover:bg-slate-800 text-white border-slate-700"
                                                : "bg-red-600 hover:bg-red-700 text-white border-red-500"
                                        }`}
                                    >
                                        {previewCameraOn ? (
                                            <>
                                                <Video className="w-4 h-4" />
                                                Camera on
                                            </>
                                        ) : (
                                            <>
                                                <VideoOff className="w-4 h-4" />
                                                Camera off
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>

                            <div className="rounded-xl bg-slate-800/80 border border-slate-700 px-4 py-3 space-y-2">
                                <div className="flex items-center justify-between text-xs">
                                    <span className="flex items-center gap-2 font-medium text-slate-200">
                                        {previewMicOn ? (
                                            <Mic className="w-3.5 h-3.5 text-emerald-400" />
                                        ) : (
                                            <MicOff className="w-3.5 h-3.5 text-red-400" />
                                        )}
                                        Microphone level
                                    </span>
                                    <span className={previewMicOn ? "text-emerald-400 font-medium" : "text-slate-400"}>
                                        {previewMicOn
                                            ? "Live"
                                            : audioAvailable
                                                ? "Muted"
                                                : "Unavailable"}
                                    </span>
                                </div>
                                <div
                                    role="meter"
                                    aria-label="Microphone level"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={previewMicOn ? previewMicLevel : 0}
                                    className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-700/80"
                                >
                                    <div
                                        className={`h-full rounded-full transition-[width] duration-75 ${
                                            previewMicOn ? "bg-emerald-400" : "bg-slate-600"
                                        }`}
                                        style={{ width: `${previewMicOn ? previewMicLevel : 0}%` }}
                                    />
                                </div>
                            </div>

                            {deviceNotice && (
                                <div
                                    role="status"
                                    className="rounded-lg bg-amber-500/15 border border-amber-500/30 px-3 py-2 text-xs text-amber-200"
                                >
                                    {deviceNotice}
                                </div>
                            )}

                            {mediaInsecure ? (
                                <div
                                    role="alert"
                                    className="rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2.5 text-xs text-red-200"
                                >
                                    <p className="font-semibold">Camera and microphone require a secure connection.</p>
                                    <p className="mt-1 text-red-200/80">
                                        Open LoopTalk using an https:// address to use your camera and microphone.
                                    </p>
                                </div>
                            ) : previewReady && (cameraIssue || micIssue) && (() => {
                                const deviceLabel = (kind) => (kind === "camera" ? "camera" : "microphone");
                                const messageFor = (kind, issue) => {
                                    if (issue === "notfound") {
                                        return kind === "camera"
                                            ? "No camera detected. You can still join with audio only."
                                            : "No microphone detected. You can still join with video only.";
                                    }
                                    if (issue === "inuse") {
                                        return `Your ${deviceLabel(kind)} is being used by another app. Close it and try again.`;
                                    }
                                    if (issue === "other") {
                                        return `We couldn't start your ${deviceLabel(kind)}. Check it is connected and try again.`;
                                    }
                                    return "";
                                };
                                const blocked = [
                                    cameraIssue === "denied" && "camera",
                                    micIssue === "denied" && "microphone",
                                ].filter(Boolean);
                                const otherMessages = [
                                    cameraIssue && cameraIssue !== "denied" && messageFor("camera", cameraIssue),
                                    micIssue && micIssue !== "denied" && messageFor("mic", micIssue),
                                ].filter(Boolean);
                                const joinMode = !cameraIssue
                                    ? "You can join with video only."
                                    : !micIssue
                                        ? "You can join with audio only."
                                        : "You can still join to listen only.";

                                return (
                                    <div
                                        role="alert"
                                        className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-xs text-amber-100 space-y-2"
                                    >
                                        {blocked.length > 0 && (
                                            <div className="space-y-1.5">
                                                <p className="font-semibold">
                                                    {blocked.length === 2
                                                        ? "Camera and microphone access is blocked."
                                                        : `${blocked[0] === "camera" ? "Camera" : "Microphone"} access is blocked.`}
                                                </p>
                                                <ol className="list-decimal list-inside space-y-0.5 text-amber-100/85">
                                                    <li>Click the lock or camera icon at the left of the address bar.</li>
                                                    <li>Set {blocked.join(" and ")} to <span className="font-semibold">Allow</span>.</li>
                                                    <li>Click <span className="font-semibold">Try again</span> below (or reload the page).</li>
                                                </ol>
                                            </div>
                                        )}
                                        {otherMessages.map((msg) => (
                                            <p key={msg} className="font-medium">{msg}</p>
                                        ))}
                                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                            <span className="text-amber-100/70">{joinMode}</span>
                                            <button
                                                type="button"
                                                onClick={handleRetryMedia}
                                                disabled={retryingMedia}
                                                className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition cursor-pointer disabled:opacity-60"
                                            >
                                                {retryingMedia ? "Trying..." : "Try again"}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className={`grid grid-cols-1 gap-3 items-end ${speakerSelectionSupported ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                                <div className="min-w-0">
                                    <label htmlFor="prejoin-camera-select" className="h-5 flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
                                        <Video className="w-3.5 h-3.5 shrink-0" />
                                        Camera
                                    </label>
                                    <select
                                        id="prejoin-camera-select"
                                        value={selectedCameraId}
                                        onChange={(e) => handleSelectCamera(e.target.value)}
                                        disabled={cameras.length === 0}
                                        className="w-full truncate px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-50 cursor-pointer"
                                    >
                                        {cameras.length === 0 ? (
                                            <option value="">No camera detected</option>
                                        ) : (
                                            <>
                                                <option value="">Default camera</option>
                                                {cameras.map((cam) => (
                                                    <option key={cam.deviceId} value={cam.deviceId}>
                                                        {cam.label}
                                                    </option>
                                                ))}
                                            </>
                                        )}
                                    </select>
                                </div>

                                <div className="min-w-0">
                                    <label htmlFor="prejoin-mic-select" className="h-5 flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
                                        <Mic className="w-3.5 h-3.5 shrink-0" />
                                        Microphone
                                    </label>
                                    <select
                                        id="prejoin-mic-select"
                                        value={selectedMicId}
                                        onChange={(e) => handleSelectMic(e.target.value)}
                                        disabled={microphones.length === 0}
                                        className="w-full truncate px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-50 cursor-pointer"
                                    >
                                        {microphones.length === 0 ? (
                                            <option value="">No microphone detected</option>
                                        ) : (
                                            <>
                                                <option value="">Default microphone</option>
                                                {microphones.map((mic) => (
                                                    <option key={mic.deviceId} value={mic.deviceId}>
                                                        {mic.label}
                                                    </option>
                                                ))}
                                            </>
                                        )}
                                    </select>
                                </div>

                                {speakerSelectionSupported && (
                                    <div className="min-w-0">
                                        <div className="h-5 flex items-center justify-between gap-2 mb-1.5">
                                            <label htmlFor="prejoin-speaker-select" className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                                                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                                                Speaker
                                            </label>
                                            <button
                                                type="button"
                                                onClick={handleTestSpeaker}
                                                disabled={testingSpeaker || speakers.length === 0}
                                                className="text-xs leading-none font-medium text-emerald-400 hover:text-emerald-300 disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                                            >
                                                {testingSpeaker ? "Playing..." : "Test speaker"}
                                            </button>
                                        </div>
                                        <select
                                            id="prejoin-speaker-select"
                                            value={selectedSpeakerId}
                                            onChange={(e) => handleSelectSpeaker(e.target.value)}
                                            disabled={speakers.length === 0}
                                            className="w-full truncate px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-50 cursor-pointer"
                                        >
                                            {speakers.length === 0 ? (
                                                <option value="">No speaker detected</option>
                                            ) : (
                                                <>
                                                    <option value="">Default speaker</option>
                                                    {speakers.map((spk) => (
                                                        <option key={spk.deviceId} value={spk.deviceId}>
                                                            {spk.label}
                                                        </option>
                                                    ))}
                                                </>
                                            )}
                                        </select>
                                    </div>
                                )}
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
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setShowSystemMessages((prev) => !prev)}
                                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-300 transition cursor-pointer"
                                        >
                                            {showSystemMessages ? "Hide system" : "Show system"}
                                        </button>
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
                                </div>

                                <div className="relative flex-1 min-h-0 flex flex-col">
                                    <div
                                        ref={chatScrollRef}
                                        onScroll={handleChatScroll}
                                        className="flex-1 overflow-y-auto p-4 space-y-3"
                                    >
                                    {(() => {
                                        const visibleMessages = showSystemMessages
                                            ? messages
                                            : messages.filter((m) => !m.isSystem);
                                        return visibleMessages.length !== 0 ? (
                                        visibleMessages.map((item, index) => {
                                            if (item.isSystem) {
                                                return (
                                                    <div key={`sys-${index}`} className="flex justify-center">
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/70 border border-slate-700/70 text-[11px] text-slate-400">
                                                            <span>{item.data}</span>
                                                            <span className="text-[10px] text-slate-500">
                                                                {formatChatTime(item.sentAt)}
                                                            </span>
                                                        </span>
                                                    </div>
                                                );
                                            }
                                            const isOwn = item.socketIdSender === socketIdRef.current;
                                            return (
                                                <div
                                                    key={index}
                                                    className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}
                                                >
                                                    <div
                                                        className={`max-w-[85%] rounded-xl px-3.5 py-2.5 border ${
                                                            isOwn
                                                                ? "bg-emerald-600/20 border-emerald-500/40"
                                                                : "bg-slate-800 border-slate-700"
                                                        }`}
                                                    >
                                                        <div className="flex items-center justify-between gap-3 mb-1">
                                                            <p className={`font-semibold text-xs truncate ${isOwn ? "text-emerald-300" : "text-emerald-400"}`}>
                                                                {isOwn ? `${item.sender} (You)` : item.sender}
                                                            </p>
                                                            <span className="text-[10px] text-slate-400 shrink-0">
                                                                {formatChatTime(item.sentAt)}
                                                            </span>
                                                        </div>
                                                        <p className="text-slate-100 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                                            {renderChatTextWithLinks(item.data)}
                                                        </p>
                                                        {isOwn && item.deliveryStatus === "pending" && (
                                                            <p className="mt-1 text-[10px] text-slate-400 text-right">
                                                                Sending...
                                                            </p>
                                                        )}
                                                        {isOwn && item.deliveryStatus === "failed" && (
                                                            <div className="mt-1 flex justify-end">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleRetryMessage(item.id)}
                                                                    className="text-[11px] font-semibold text-red-400 hover:text-red-300 underline cursor-pointer"
                                                                >
                                                                    Failed – Retry
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="flex flex-col items-center justify-center h-full text-slate-500">
                                            <MessageSquare className="w-12 h-12 mb-2 opacity-50" />
                                            <p>No messages yet</p>
                                        </div>
                                    );
                                    })()}
                                    </div>
                                    {isChatScrolledUp && hasUnseenScrolledMessages && (
                                        <button
                                            type="button"
                                            onClick={scrollChatToBottom}
                                            className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg transition cursor-pointer"
                                        >
                                            New messages
                                        </button>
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
                                            type="button"
                                            onClick={sendMessage}
                                            disabled={!canChat || sendingChat || !message.trim() || message.trim().length > MAX_CHAT_LENGTH}
                                            aria-label="Send message"
                                            className="px-4 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            <Send className="w-5 h-5" />
                                        </button>
                                    </div>
                                    {canChat && (
                                        <div className="flex items-center justify-between text-[11px]">
                                            <span className={message.trim().length > MAX_CHAT_LENGTH ? "text-red-400" : "text-slate-500"}>
                                                {message.trim().length > MAX_CHAT_LENGTH
                                                    ? `Over limit by ${message.trim().length - MAX_CHAT_LENGTH}`
                                                    : ""}
                                            </span>
                                            <span
                                                className={
                                                    message.trim().length > MAX_CHAT_LENGTH
                                                        ? "text-red-400 font-semibold"
                                                        : message.trim().length >= 900
                                                            ? "text-amber-400 font-medium"
                                                            : "text-slate-400"
                                                }
                                            >
                                                {message.trim().length} / {MAX_CHAT_LENGTH}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {showParticipants && (
                        <div className="fixed right-4 top-4 bottom-24 w-96 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col z-50">
                            <div className="flex items-center justify-between gap-2 p-4 border-b border-slate-800">
                                <h2 className="text-lg font-semibold text-white">
                                    Participants ({Math.max(1, Object.keys(participants).length)})
                                </h2>
                                <div className="flex items-center gap-2">
                                    {isPrivileged && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setMuteAllPreventUnmute(false);
                                                setMuteAllModalOpen(true);
                                            }}
                                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white transition cursor-pointer"
                                        >
                                            Mute all
                                        </button>
                                    )}
                                    <button
                                        onClick={() => setShowParticipants(false)}
                                        className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                                    >
                                        <X className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>
                            <div className="px-4 pt-3 pb-2 border-b border-slate-800/80">
                                <div className="relative">
                                    <input
                                        type="text"
                                        value={participantSearch}
                                        onChange={(e) => setParticipantSearch(e.target.value)}
                                        placeholder="Search participants..."
                                        aria-label="Search participants"
                                        className="w-full px-3 py-2 pr-8 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                    />
                                    {participantSearch && (
                                        <button
                                            type="button"
                                            aria-label="Clear search"
                                            onClick={() => setParticipantSearch("")}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                                {(() => {
                                    const searchQuery = participantSearch.trim().toLowerCase();
                                    const filteredWaiting = searchQuery
                                        ? waitingList.filter((w) =>
                                            String(w.displayName || "").toLowerCase().includes(searchQuery)
                                        )
                                        : waitingList;
                                    if (!isPrivileged || filteredWaiting.length === 0) return null;
                                    return (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                                                Waiting ({filteredWaiting.length})
                                            </p>
                                            <button
                                                type="button"
                                                onClick={handleAdmitAllWaiting}
                                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition cursor-pointer"
                                            >
                                                Admit all
                                            </button>
                                        </div>
                                        {filteredWaiting.map((entry) => (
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
                                    );
                                })()}

                                {(() => {
                                    const searchQuery = participantSearch.trim().toLowerCase();
                                    const allEntries = Object.entries(participants)
                                        .map(([id, name]) => {
                                            const role =
                                                id === socketIdRef.current ? myRole : participantRoles[id];
                                            return { id, name, role };
                                        })
                                        .filter((e) =>
                                            !searchQuery || String(e.name || "").toLowerCase().includes(searchQuery)
                                        );
                                    const hostEntries = allEntries
                                        .filter((e) => e.role === "host" || e.role === "cohost")
                                        .sort((a, b) => (a.role === "host" ? -1 : b.role === "host" ? 1 : 0));
                                    const memberEntries = allEntries.filter(
                                        (e) => e.role !== "host" && e.role !== "cohost"
                                    );

                                    const renderEntry = ({ id, name, role }) => {
                                        const isSelf = id === socketIdRef.current;
                                        const entryIsGuest = isSelf ? Boolean(guest) : Boolean(guestFlags[id]);
                                        const entryAvatar = isSelf ? userData?.avatar : participantAvatars[id];
                                        const entryStatus = isSelf
                                            ? { micOn: Boolean(audio), cameraOn: Boolean(video), screenSharing: Boolean(screen) }
                                            : participantMediaStatus[id];
                                        return (
                                            <div
                                                key={id}
                                                className="relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-800/70 border border-slate-800"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    {entryAvatar ? (
                                                        <img
                                                            src={entryAvatar}
                                                            alt={name}
                                                            className="w-8 h-8 rounded-full object-cover border border-slate-700 shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-8 h-8 rounded-full bg-slate-700 border border-slate-600 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                                                            {initialsOf(name)}
                                                        </div>
                                                    )}
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span className="text-sm text-white font-medium truncate">
                                                            {name}
                                                            {isSelf && (
                                                                <span className="text-xs font-normal text-slate-400"> (You)</span>
                                                            )}
                                                        </span>
                                                        <RoleBadge role={role} isGuest={entryIsGuest} />
                                                    </div>
                                                </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {entryStatus?.screenSharing && (
                                                    <span title="Sharing screen" className="text-emerald-400">
                                                        <MonitorUp className="w-3.5 h-3.5" />
                                                    </span>
                                                )}
                                                <span
                                                    title={entryStatus?.micOn ? "Microphone on" : "Muted"}
                                                    className={entryStatus?.micOn ? "text-slate-300" : "text-red-400"}
                                                >
                                                    {entryStatus?.micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                                                </span>
                                                <span
                                                    title={entryStatus?.cameraOn ? "Camera on" : "Camera off"}
                                                    className={entryStatus?.cameraOn ? "text-slate-300" : "text-slate-500"}
                                                >
                                                    {entryStatus?.cameraOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                                                </span>
                                                {id !== socketIdRef.current && (isPrivileged && !(isCoHost && role === "host")) && (
                                                    <div className="relative shrink-0">
                                                        <button
                                                            type="button"
                                                            aria-label={`Actions for ${name}`}
                                                            onClick={() =>
                                                                setOpenActionMenuId((cur) => (cur === id ? null : id))
                                                            }
                                                            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700 transition cursor-pointer"
                                                        >
                                                            <MoreVertical className="w-4 h-4" />
                                                        </button>
                                                    {openActionMenuId === id && (
                                                        <div
                                                            role="menu"
                                                            className="absolute right-0 top-full mt-1 w-48 py-1.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl z-50"
                                                        >
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionMenuId(null);
                                                                    handleMuteParticipant(id);
                                                                }}
                                                                className="w-full text-left px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                            >
                                                                Mute
                                                            </button>
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionMenuId(null);
                                                                    handleAskToUnmute(id);
                                                                }}
                                                                className="w-full text-left px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                            >
                                                                Ask to unmute
                                                            </button>
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionMenuId(null);
                                                                    handleStopVideo(id);
                                                                }}
                                                                className="w-full text-left px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                            >
                                                                Stop video
                                                            </button>
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionMenuId(null);
                                                                    handleAskToStartVideo(id);
                                                                }}
                                                                className="w-full text-left px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                            >
                                                                Ask to start video
                                                            </button>
                                                            <button
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={() => {
                                                                    setOpenActionMenuId(null);
                                                                    handleRenameParticipant(id);
                                                                }}
                                                                className="w-full text-left px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                            >
                                                                Rename
                                                            </button>
                                                            {isHost && role !== "host" && (
                                                                <>
                                                                    <div className="my-1 border-t border-slate-800" />
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        onClick={() => {
                                                                            setOpenActionMenuId(null);
                                                                            handleToggleCoHost(id, role !== "cohost");
                                                                        }}
                                                                        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                                    >
                                                                        {role === "cohost" ? "Remove co-host" : "Make co-host"}
                                                                    </button>
                                                                    {!entryIsGuest && (
                                                                        <button
                                                                            type="button"
                                                                            role="menuitem"
                                                                            onClick={() => {
                                                                                setOpenActionMenuId(null);
                                                                                handleTransferHost(id);
                                                                            }}
                                                                            className="w-full text-left px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-slate-800 transition cursor-pointer"
                                                                        >
                                                                            Make host
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                            {role !== "host" && (
                                                                <>
                                                                    <div className="my-1 border-t border-slate-800" />
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        onClick={() => {
                                                                            setOpenActionMenuId(null);
                                                                            handleRemoveParticipant(id);
                                                                        }}
                                                                        className="w-full text-left px-3 py-2 text-xs font-medium text-red-400 hover:bg-slate-800 transition cursor-pointer"
                                                                    >
                                                                        Remove
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        onClick={() => {
                                                                            setOpenActionMenuId(null);
                                                                            handleBanParticipant(id);
                                                                        }}
                                                                        className="w-full text-left px-3 py-2 text-xs font-medium text-red-400 hover:bg-slate-800 transition cursor-pointer"
                                                                    >
                                                                        Ban
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                    };

                                    return (
                                        <>
                                            {searchQuery && hostEntries.length === 0 && memberEntries.length === 0 ? (
                                                <p className="text-xs text-slate-400 text-center py-6">
                                                    No participants match &ldquo;{participantSearch.trim()}&rdquo;.
                                                </p>
                                            ) : (
                                                <>
                                                    {hostEntries.length > 0 && (
                                                        <div className="space-y-2">
                                                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                                                Hosts ({hostEntries.length})
                                                            </p>
                                                            {hostEntries.map(renderEntry)}
                                                        </div>
                                                    )}
                                                    <div className="space-y-2">
                                                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                                            Participants ({memberEntries.length})
                                                        </p>
                                                        {memberEntries.length > 0 ? (
                                                            memberEntries.map(renderEntry)
                                                        ) : (
                                                            <p className="text-xs text-slate-500 px-1">
                                                                No other participants yet.
                                                            </p>
                                                        )}
                                                    </div>
                                                </>
                                            )}
                                        </>
                                    );
                                })()}
                            </div>
                        </div>
                    )}

                    <div className="relative h-screen flex flex-col bg-slate-950">
                        <div className="flex-1 min-h-0 p-3 sm:p-4 pb-24 flex items-center justify-center overflow-y-auto">
                            <div
                                className={`w-full h-full grid gap-3 sm:gap-4 ${
                                    videos.length <= 1
                                        ? `grid-cols-1 auto-rows-fr ${
                                            videos.some((v) => participantMediaStatus[v.socketId]?.screenSharing)
                                                ? "max-w-7xl"
                                                : "max-w-5xl"
                                        }`
                                        : videos.length === 2
                                            ? "grid-cols-1 md:grid-cols-2 max-w-6xl auto-rows-fr"
                                            : videos.length <= 4
                                                ? "grid-cols-1 sm:grid-cols-2 max-w-6xl auto-rows-fr"
                                                : videos.length <= 9
                                                    ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-fr"
                                                    : "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 auto-rows-min content-start"
                                }`}
                            >
                            {videos.map((video) => {
                                const hasLiveVideo = Boolean(
                                    video.stream?.getVideoTracks?.().some((t) => t.readyState === "live" && t.enabled)
                                );
                                const remoteStatus = participantMediaStatus[video.socketId];
                                const showVideo = remoteStatus
                                    ? Boolean(remoteStatus.cameraOn || remoteStatus.screenSharing)
                                    : hasLiveVideo;
                                const isRemoteMuted = remoteStatus ? !remoteStatus.micOn : false;
                                const isRemoteSharing = Boolean(remoteStatus?.screenSharing);
                                const remoteAvatar = participantAvatars[video.socketId];
                                const remoteName = participants[video.socketId] || 'Unknown';
                                return (
                                <div 
                                    key={video.socketId}
                                    className={`relative min-h-0 rounded-xl overflow-hidden bg-slate-900 border border-slate-800 shadow-xl ${
                                        videos.length > 9 ? "aspect-video" : "h-full"
                                    }`}
                                >
                                    <video
                                        data-socket={video.socketId}
                                        ref={ref => {
                                            if (ref && video.stream) {
                                                ref.srcObject = video.stream;
                                            }
                                        }}
                                        autoPlay
                                        playsInline
                                        className={`w-full h-full ${isRemoteSharing ? 'object-contain bg-black' : 'object-cover'} ${showVideo ? '' : 'opacity-0'}`}
                                    />
                                    {!showVideo && (
                                        <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                                            {remoteAvatar ? (
                                                <img
                                                    src={remoteAvatar}
                                                    alt={remoteName}
                                                    className="w-20 h-20 rounded-full object-cover border-2 border-slate-700"
                                                />
                                            ) : (
                                                <div className="w-20 h-20 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-2xl font-semibold text-white">
                                                    {initialsOf(remoteName)}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    {isRemoteSharing && (
                                        <div className="absolute top-3 right-3 flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600/90 text-white text-[11px] font-medium">
                                            <MonitorUp className="w-3.5 h-3.5" />
                                            Sharing
                                        </div>
                                    )}
                                    <div className="absolute bottom-3 left-3 flex items-center gap-1.5 max-w-[85%] px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700">
                                        {isRemoteMuted && (
                                            <MicOff aria-label="Muted" className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                        )}
                                        <span className="text-xs text-white font-medium truncate">
                                            {remoteName}
                                        </span>
                                        <RoleBadge role={participantRoles[video.socketId]} isGuest={Boolean(guestFlags[video.socketId])} />
                                    </div>

                                </div>
                                );
                            })}
                            </div>
                        </div>

                        <div className="absolute bottom-24 right-4 w-44 h-28 sm:w-64 sm:h-40 rounded-xl overflow-hidden bg-slate-900 border-2 border-slate-800 shadow-2xl">
                            <video 
                                ref={localVideoref} 
                                autoPlay 
                                muted
                                playsInline
                                className={`w-full h-full ${screen ? 'object-contain bg-black' : 'object-cover'} ${video || screen ? '' : 'opacity-0'}`}
                            />
                            {!video && !screen && (
                                <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                                    {userData?.avatar ? (
                                        <img
                                            src={userData.avatar}
                                            alt={username}
                                            className="w-14 h-14 rounded-full object-cover border-2 border-slate-700"
                                        />
                                    ) : (
                                        <div className="w-14 h-14 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-lg font-semibold text-white">
                                            {initialsOf(username)}
                                        </div>
                                    )}
                                </div>
                            )}
                            <div className="absolute top-2 left-2 flex items-center gap-1.5 max-w-[92%] px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700">
                                {!audio && (
                                    <MicOff aria-label="Muted" className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                )}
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
                                    {!showModal && newMessages > 0 && (
                                        <span className="absolute -top-1 -right-1 w-6 h-6 bg-emerald-600 rounded-full flex items-center justify-center text-xs font-bold">
                                            {newMessages > 99 ? '99+' : newMessages}
                                        </span>
                                    )}
                                </button>

                                {isPrivileged && (
                                    <div className="relative">
                                        <button
                                            onClick={() => setHostToolsOpen((prev) => !prev)}
                                            title="Host tools"
                                            aria-label="Host tools"
                                            aria-haspopup="menu"
                                            aria-expanded={hostToolsOpen}
                                            className={`relative p-4 rounded-xl transition ${
                                                hostToolsOpen
                                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                    : 'bg-slate-800 hover:bg-slate-700 text-white'
                                            }`}
                                        >
                                            <ShieldCheck className="w-6 h-6" />
                                            {meetingSettings.isLocked && (
                                                <span className="absolute -top-1 -right-1 w-5 h-5 bg-amber-500 rounded-full flex items-center justify-center">
                                                    <Lock className="w-3 h-3 text-slate-950" />
                                                </span>
                                            )}
                                        </button>
                                        {hostToolsOpen && (
                                            <div
                                                role="menu"
                                                className="absolute bottom-full right-0 mb-3 w-72 py-2 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl z-50"
                                            >
                                                <p className="px-4 pt-1 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                                                    Host tools
                                                </p>
                                                <button
                                                    type="button"
                                                    role="menuitem"
                                                    onClick={() => {
                                                        setHostToolsOpen(false);
                                                        handleCopyMeetingInvite();
                                                    }}
                                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-emerald-400 hover:bg-slate-800 transition cursor-pointer"
                                                >
                                                    Copy invite
                                                </button>
                                                <button
                                                    type="button"
                                                    role="menuitem"
                                                    disabled={Boolean(savingSettingKey)}
                                                    onClick={() => handleToggleMeetingSetting("isLocked")}
                                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-100 hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                                                >
                                                    {meetingSettings.isLocked
                                                        ? <Unlock className="w-4 h-4 text-amber-400" />
                                                        : <Lock className="w-4 h-4 text-slate-300" />}
                                                    {meetingSettings.isLocked ? "Unlock meeting" : "Lock meeting"}
                                                </button>
                                                <button
                                                    type="button"
                                                    role="menuitem"
                                                    onClick={() => {
                                                        setHostToolsOpen(false);
                                                        setMuteAllPreventUnmute(false);
                                                        setMuteAllModalOpen(true);
                                                    }}
                                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-100 hover:bg-slate-800 transition cursor-pointer"
                                                >
                                                    <MicOff className="w-4 h-4 text-slate-300" />
                                                    Mute all
                                                </button>
                                                <div className="my-2 border-t border-slate-800" />
                                                <p className="px-4 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                                                    Let participants
                                                </p>
                                                {[
                                                    { key: "allowChat", label: "Send chat messages" },
                                                    { key: "allowScreenShare", label: "Share their screen" },
                                                    { key: "allowSelfUnmute", label: "Unmute themselves" },
                                                    { key: "allowSelfRename", label: "Rename themselves" },
                                                ].map(({ key, label }) => {
                                                    const enabled = meetingSettings[key] !== false;
                                                    return (
                                                        <button
                                                            key={key}
                                                            type="button"
                                                            role="menuitemcheckbox"
                                                            aria-checked={enabled}
                                                            disabled={Boolean(savingSettingKey)}
                                                            onClick={() => handleToggleMeetingSetting(key)}
                                                            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-slate-100 hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                                                        >
                                                            <span>{label}</span>
                                                            <span
                                                                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${
                                                                    enabled ? 'bg-emerald-600' : 'bg-slate-700'
                                                                }`}
                                                            >
                                                                <span
                                                                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${
                                                                        enabled ? 'left-4' : 'left-0.5'
                                                                    }`}
                                                                />
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}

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

            {isHost && hostLeaveModalOpen && (() => {
                const eligibleNewHosts = Object.entries(participants).filter(
                    ([id]) => id !== socketIdRef.current && !guestFlags[id]
                );
                return (
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="host-leave-title"
                        className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
                    >
                        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h3 id="host-leave-title" className="text-lg font-semibold text-white">
                                        Leave or end meeting?
                                    </h3>
                                    <p className="text-sm text-slate-400 mt-1">
                                        End the meeting for everyone, or leave and let someone else host.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setHostLeaveModalOpen(false)}
                                    aria-label="Close"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {eligibleNewHosts.length > 0 && (
                                <div className="space-y-1.5">
                                    <label
                                        htmlFor="new-host-select"
                                        className="block text-xs font-medium text-slate-300"
                                    >
                                        Assign a new host before leaving (optional)
                                    </label>
                                    <select
                                        id="new-host-select"
                                        value={selectedNewHostId}
                                        onChange={(e) => setSelectedNewHostId(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                    >
                                        <option value="">Assign automatically</option>
                                        {eligibleNewHosts.map(([id, name]) => (
                                            <option key={id} value={id}>
                                                {name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="flex flex-col gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={hostLeaveBusy}
                                    onClick={handleEndMeetingForAll}
                                    className="w-full px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
                                >
                                    End meeting for all
                                </button>
                                <button
                                    type="button"
                                    disabled={hostLeaveBusy}
                                    onClick={handleHostLeaveOnly}
                                    className="w-full px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
                                >
                                    Leave meeting
                                </button>
                                <button
                                    type="button"
                                    disabled={hostLeaveBusy}
                                    onClick={() => setHostLeaveModalOpen(false)}
                                    className="w-full px-4 py-2 rounded-lg text-sm font-medium text-slate-400 hover:text-white transition cursor-pointer"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {startVideoPrompt && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="start-video-prompt-title"
                    className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
                >
                    <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                        <div>
                            <h3 id="start-video-prompt-title" className="text-lg font-semibold text-white">
                                Start your video?
                            </h3>
                            <p className="text-sm text-slate-300 mt-1">
                                {startVideoPrompt.message || "The host would like you to start your video."}
                            </p>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={handleDeclineStartVideoPrompt}
                                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white transition cursor-pointer"
                            >
                                Decline
                            </button>
                            <button
                                type="button"
                                onClick={handleAcceptStartVideoPrompt}
                                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white transition cursor-pointer"
                            >
                                Start video
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {unmutePrompt && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="unmute-prompt-title"
                    className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
                >
                    <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                        <div>
                            <h3 id="unmute-prompt-title" className="text-lg font-semibold text-white">
                                Unmute your microphone?
                            </h3>
                            <p className="text-sm text-slate-300 mt-1">
                                {unmutePrompt.message || "The host would like you to unmute."}
                            </p>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={handleDeclineUnmutePrompt}
                                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white transition cursor-pointer"
                            >
                                Stay muted
                            </button>
                            <button
                                type="button"
                                onClick={handleAcceptUnmutePrompt}
                                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white transition cursor-pointer"
                            >
                                Unmute
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isPrivileged && muteAllModalOpen && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="mute-all-title"
                    className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
                >
                    <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h3 id="mute-all-title" className="text-lg font-semibold text-white">
                                    Mute all participants?
                                </h3>
                                <p className="text-sm text-slate-400 mt-1">
                                    Everyone except the host and co-hosts will be muted, including screen-share audio.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setMuteAllModalOpen(false)}
                                aria-label="Close"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-800/70 border border-slate-700/80 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={muteAllPreventUnmute}
                                onChange={(e) => setMuteAllPreventUnmute(e.target.checked)}
                                className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                            />
                            <span className="text-sm text-slate-200">
                                Prevent participants from unmuting themselves
                            </span>
                        </label>

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setMuteAllModalOpen(false)}
                                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleMuteAll}
                                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-sm font-semibold text-white transition cursor-pointer"
                            >
                                Mute all
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isPrivileged && (
                <MeetingSettingsPanel
                    isOpen={settingsOpen}
                    onClose={() => setSettingsOpen(false)}
                    meetingCode={meetingCode}
                    meetingTitle={initialPreview?.title || "LoopTalk Meeting"}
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
