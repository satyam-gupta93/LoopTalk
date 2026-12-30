import React, { useContext, useEffect, useRef, useState } from 'react'
import server from '../../environment';
import { AuthContext } from '../contexts/AuthContext';
import MeetingSettingsPanel from '../components/MeetingSettingsPanel';
import useHandAlert from '../hooks/useHandAlert';
import useReactions from '../hooks/useReactions';
import usePolls from '../hooks/usePolls';
import useQuestions from '../hooks/useQuestions';
import useTimerSound from '../hooks/useTimerSound';
import { ScreenReactions } from '../components/meeting/Reactions';
import { getRoleChangeNotice } from '../components/RoleBadge';
import { formatMeetingInvite } from '../utils/meetingInvite';
import { MAX_CHAT_HISTORY, MAX_CHAT_LENGTH, validateDisplayName } from '../utils/meetingFormat';
import {
    applyScreenShareQuality,
    classifyDisplayMediaError,
    classifyMediaError,
    createPlaceholderStream,
    isInsecureMediaContext,
    isScreenShareSupported,
    isSharingCurrentTab,
    isSpeakerSelectionSupported,
    loadSavedDevices,
    playArrivalChime,
    requestAudioStream,
    requestVideoStream,
    saveDeviceChoices,
} from '../utils/meetingMedia';
import useMeetingSocket from '../hooks/useMeetingSocket';
import usePeerConnections from '../hooks/usePeerConnections';
import useActiveSpeaker from '../hooks/useActiveSpeaker';
import PreJoinScreen from '../components/meeting/PreJoinScreen';
import VideoStage from '../components/meeting/VideoStage';
import ControlBar from '../components/meeting/ControlBar';
import MeetingHeader from '../components/meeting/MeetingHeader';
import ChatPanel from '../components/meeting/ChatPanel';
import ParticipantPanel from '../components/meeting/ParticipantPanel';
import HostControlsPanel from '../components/meeting/HostControlsPanel';
import MeetingToolsPanel from '../components/meeting/MeetingToolsPanel';
import PollsPanel from '../components/meeting/PollsPanel';
import QuestionsPanel from '../components/meeting/QuestionsPanel';
import HighlightedQuestion from '../components/meeting/HighlightedQuestion';
import TimerPanel from '../components/meeting/TimerPanel';
import NotesPanel from '../components/meeting/NotesPanel';
import createNotesClient from '../utils/notesClient';
import WhiteboardPanel from '../components/meeting/WhiteboardPanel';
import createWhiteboardClient from '../utils/whiteboardClient';
import InCallSettingsModal from '../components/meeting/InCallSettingsModal';
import { ConnectionLostScreen, WaitingRoomScreen } from '../components/meeting/MeetingStatusScreens';
import {
    ConsentDialog,
    DuplicateTabBanner,
    HostLeaveDialog,
    MuteAllDialog,
    HandAlert,
    NoticeStack,
    PollAlert,
    WhiteboardAlert,
    PresenterBanner,
    ReconnectingBanner,
    ScreenShareBlockedDialog,
    ScreenSharePreview,
    WaitingRoomAlert,
} from '../components/meeting/MeetingDialogs';

const server_url = server;

// Task P.2 — Per-room live state snapshot received on join and on reconnect.
const EMPTY_ROOM_STATE = {
    activeSharer: null,
    spotlight: null,
    raisedHands: [],
    activePoll: null,
    timer: null,
    agenda: [],
    whiteboardPresenter: null,
};

// How long "opened the whiteboard" stays. After that, the dot on Meeting tools still shows it.
const WHITEBOARD_ALERT_MS = 15000;

const LAYOUT_STORAGE_KEY = "looptalk_meeting_layout";
const VALID_LAYOUTS = new Set(["auto", "grid", "speaker", "sidebar"]);
const loadSavedLayout = () => {
    try {
        const saved = localStorage.getItem(LAYOUT_STORAGE_KEY);
        return VALID_LAYOUTS.has(saved) ? saved : "auto";
    } catch {
        return "auto";
    }
};

const TILES_PER_PAGE_STORAGE_KEY = "looptalk_tiles_per_page";
const HIDE_NO_VIDEO_STORAGE_KEY = "looptalk_hide_no_video";
const VALID_TILES_PER_PAGE = new Set([4, 9, 16, 25]);
const loadSavedTilesPerPage = () => {
    try {
        const saved = Number(localStorage.getItem(TILES_PER_PAGE_STORAGE_KEY));
        return VALID_TILES_PER_PAGE.has(saved) ? saved : 9;
    } catch {
        return 9;
    }
};
const HIDE_REACTIONS_STORAGE_KEY = "looptalk_hide_reactions";
const TIMER_SOUND_MUTED_STORAGE_KEY = "looptalk_timer_sound_muted";
const loadSavedFlag = (key) => {
    try {
        return localStorage.getItem(key) === "true";
    } catch {
        return false;
    }
};
const saveLocal = (key, value) => {
    try {
        localStorage.setItem(key, String(value));
    } catch {
        // ignore storage errors (e.g. private browsing quota)
    }
};

const VideoMeet = ({ meetingCode, initialPreview, guest = null, invitePasscode = "", onJoinRejected }) => {

    const { userData, getAccessToken, updateMeetingSettings, endMeeting, getMeetingPassword } = useContext(AuthContext);

    const { socketRef, socketIdRef, bindHandlers, connectSocket, disconnectSocket } = useMeetingSocket(server_url);
    const {
        videos,
        closeAllPeerConnections,
        handleSignal,
        handleUserJoined,
        shareStreamWithPeers,
        addScreenStream,
        removeScreenStream,
        removeRemoteVideo,
        removeRemoteStream,
        resetRemoteVideos,
    } = usePeerConnections({ socketRef, socketIdRef });

    // Task 5.6 — Live meeting settings and the current user's role.
    const [meetingSettings, setMeetingSettings] = useState(initialPreview?.settings || {});
    const [hasMeetingPassword, setHasMeetingPassword] = useState(Boolean(initialPreview?.hasPassword));
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [inCallSettingsOpen, setInCallSettingsOpen] = useState(false);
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
    const participantMediaStatusRef = useRef(participantMediaStatus);
    participantMediaStatusRef.current = participantMediaStatus;
    const { activeSpeakerId, speakingIds } = useActiveSpeaker({ videos, participantMediaStatus });
    // Task 16.8 — Set on reconnect while our share is still live so we re-claim the sharer slot after rejoining.
    const reclaimShareOnJoinRef = useRef(false);
    const [participantAvatars, setParticipantAvatars] = useState({});
    // Task P.2 — Live room state snapshot (activeSharer, spotlight, raisedHands, activePoll, timer).
    const [roomState, setRoomState] = useState(EMPTY_ROOM_STATE);
    const roomStateRef = useRef(roomState);
    roomStateRef.current = roomState;
    const { noteRaisedHands, resetKnownHands, dismissHandAlert, alertedHandsIn } = useHandAlert({ socketIdRef });
    const { screenReactions, tileReactions, showReaction } = useReactions();
    // Task 17.1 — Per-user layout preference ("auto" | "grid" | "speaker" | "sidebar"), persisted in localStorage.
    const [layout, setLayout] = useState(loadSavedLayout);
    const handleChangeLayout = (nextLayout) => {
        if (!VALID_LAYOUTS.has(nextLayout)) return;
        setLayout(nextLayout);
        saveLocal(LAYOUT_STORAGE_KEY, nextLayout);
    };
    // Task 17.3 — Grid pagination preferences.
    const [tilesPerPage, setTilesPerPage] = useState(loadSavedTilesPerPage);
    const [hideNoVideo, setHideNoVideo] = useState(() => loadSavedFlag(HIDE_NO_VIDEO_STORAGE_KEY));
    const handleChangeTilesPerPage = (count) => {
        if (!VALID_TILES_PER_PAGE.has(count)) return;
        setTilesPerPage(count);
        saveLocal(TILES_PER_PAGE_STORAGE_KEY, count);
    };
    const handleToggleHideNoVideo = () => {
        const next = !hideNoVideo;
        setHideNoVideo(next);
        saveLocal(HIDE_NO_VIDEO_STORAGE_KEY, next);
    };
    // Task 22.2 — Mutes the timer's end sound on this device only.
    const [timerSoundMuted, setTimerSoundMuted] = useState(() => loadSavedFlag(TIMER_SOUND_MUTED_STORAGE_KEY));
    const handleToggleTimerSound = () => {
        const next = !timerSoundMuted;
        setTimerSoundMuted(next);
        saveLocal(TIMER_SOUND_MUTED_STORAGE_KEY, next);
    };
    useTimerSound(roomState.timer, timerSoundMuted);
    // Task 19.3 — Hides reactions on this screen only; sending still works and others still see them.
    const [hideReactions, setHideReactions] = useState(() => loadSavedFlag(HIDE_REACTIONS_STORAGE_KEY));
    const handleToggleHideReactions = () => {
        const next = !hideReactions;
        setHideReactions(next);
        saveLocal(HIDE_REACTIONS_STORAGE_KEY, next);
    };
    // Task 17.8 — Self-view options (local only; never turns off the outgoing camera).
    const [hideSelfView, setHideSelfView] = useState(false);
    const [mirrorSelfView, setMirrorSelfView] = useState(true);
    const [meetingMinimized, setMeetingMinimized] = useState(false);
    // Task 17.9 — Whole-meeting fullscreen toggle.
    const meetingRootRef = useRef(null);
    const [isMeetingFullscreen, setIsMeetingFullscreen] = useState(false);
    useEffect(() => {
        const onFsChange = () => setIsMeetingFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener("fullscreenchange", onFsChange);
        return () => document.removeEventListener("fullscreenchange", onFsChange);
    }, []);
    const handleToggleMeetingFullscreen = async () => {
        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else if (meetingRootRef.current?.requestFullscreen) {
                await meetingRootRef.current.requestFullscreen();
            }
        } catch {
            // ignore browser fullscreen restrictions
        }
    };
    // Task 17.7 — Per-viewer "Exit spotlight view" keyed by spotlight socketId + setAt so a new spotlight re-applies.
    const [dismissedSpotlightKey, setDismissedSpotlightKey] = useState(null);
    const currentSpotlightKey = roomState.spotlight?.socketId
        ? `${roomState.spotlight.socketId}:${roomState.spotlight.setAt || 0}`
        : null;
    const spotlightDismissed = Boolean(currentSpotlightKey && dismissedSpotlightKey === currentSpotlightKey);

    const handleSetSpotlight = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        emitHostAction("set-spotlight", { targetSocketId }, NO_PERMISSION);
    };

    const handleRemoveSpotlight = () => {
        if (!isPrivileged || !socketRef.current) return;
        emitHostAction("set-spotlight", { targetSocketId: null }, NO_PERMISSION);
    };
    const [pinnedTile, setPinnedTile] = useState(null);
    const pinnedTileRef = useRef(null);
    pinnedTileRef.current = pinnedTile;
    const handleTogglePin = (video, isScreenShare = false) => {
        if (!video) return;
        const key = video.key || video.socketId;
        setPinnedTile((cur) =>
            cur?.key === key ? null : { key, socketId: video.socketId, isScreenShare: Boolean(isScreenShare) }
        );
    };
    const [showParticipants, setShowParticipants] = useState(false);
    const [showHostControls, setShowHostControls] = useState(false);
    // The open Meeting tools panel: "menu", "polls", "questions", "timer", "notes", "whiteboard" or null.
    // Only one is ever open.
    const [openTool, setOpenTool] = useState(null);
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
    // Task 9.9 — Host leave choice modal (Leave meeting + optional new host, or End meeting for all).
    const [hostLeaveModalOpen, setHostLeaveModalOpen] = useState(false);
    const [selectedNewHostId, setSelectedNewHostId] = useState("");
    const [hostLeaveBusy, setHostLeaveBusy] = useState(false);
    const isHost = myRole === "host";
    const isCoHost = myRole === "cohost";
    const isPrivileged = isHost || isCoHost;
    const { setPolls, setOwnVote, setPollResults, needsVote, hasFinalResults, showPollAlert, dismissPollAlert, showPollList, pollsPanelProps } = usePolls({
        socketRef,
        activePoll: roomState.activePoll,
        canManage: isPrivileged,
        panelOpen: openTool === "polls",
    });
    const canAsk = isPrivileged || meetingSettings.allowQuestions !== false;
    const { setQuestions, highlightedQuestion, setHighlighted, questionsPanelProps } = useQuestions({ socketRef, canAsk, canManage: isPrivileged });
    // Task 23.1 — Kept here rather than in the panel, so notes stay up to date while it is closed.
    const [notes] = useState(() => createNotesClient(() => socketRef.current));
    const canEditNotes = isPrivileged || meetingSettings.notesEdit !== false;
    // Task 24.1 — Kept here for the same reason as the notes.
    const [whiteboard] = useState(() => createWhiteboardClient(() => socketRef.current));
    const canDraw = isPrivileged || meetingSettings.whiteboardEdit !== false;
    const whiteboardOpen = openTool === "whiteboard";
    // The host or co-host whose whiteboard the others follow, and whether that is someone else.
    const { whiteboardPresenter } = roomState;
    const whiteboardLive = Boolean(whiteboardPresenter && whiteboardPresenter.socketId !== socketIdRef.current);
    const whiteboardSince = whiteboardPresenter?.since || null;
    const [seenWhiteboardSince, setSeenWhiteboardSince] = useState(null);
    const showWhiteboardAlert = whiteboardLive && !whiteboardOpen && seenWhiteboardSince !== whiteboardSince;
    useEffect(() => {
        whiteboard.setPresenting(isPrivileged && whiteboardOpen);
    }, [whiteboard, isPrivileged, whiteboardOpen]);
    useEffect(() => {
        if (!whiteboardSince) return undefined;
        const markSeen = () => setSeenWhiteboardSince(whiteboardSince);
        if (whiteboardOpen) {
            markSeen();
            return undefined;
        }
        const id = setTimeout(markSeen, WHITEBOARD_ALERT_MS);
        return () => clearTimeout(id);
    }, [whiteboardSince, whiteboardOpen]);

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
    const canReact = isPrivileged || meetingSettings.allowReactions !== false;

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

    const localVideoref = useRef();
    const waitingVideoRef = useRef(null);

    const [videoAvailable, setVideoAvailable] = useState(true);
    const [audioAvailable, setAudioAvailable] = useState(true);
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
    const [video, setVideo] = useState(false);
    const [audio, setAudio] = useState(false);
    const [screen, setScreen] = useState(false);
    // Task 16.2 / 16.4 — Keep the screen-share stream separate from the camera stream (`window.localStream`).
    const screenStreamRef = useRef(null);
    const [screenShareStream, setScreenShareStream] = useState(null);
    const [screenStreamId, setScreenStreamId] = useState(null);
    const [screenHasAudio, setScreenHasAudio] = useState(false);
    const [isMirroringSelfTab, setIsMirroringSelfTab] = useState(false);
    const mediaStateRef = useRef({ micOn: false, cameraOn: false, screenSharing: false, screenStreamId: null });
    mediaStateRef.current = {
        micOn: Boolean(audio),
        cameraOn: Boolean(video),
        screenSharing: Boolean(screen),
        screenStreamId: screen ? screenStreamId : null,
    };
    const screenRef = useRef(false);
    screenRef.current = Boolean(screen);
    const [showModal, setModal] = useState(false);
    const showModalRef = useRef(showModal);
    showModalRef.current = showModal;
    const [screenAvailable, setScreenAvailable] = useState(() => isScreenShareSupported());
    const [screenShareBlockedOpen, setScreenShareBlockedOpen] = useState(false);
    const [messages, setMessages] = useState([])
    // Task 13.7 — Per-user toggle to show/hide system messages in chat (shown by default).
    const [showSystemMessages, setShowSystemMessages] = useState(true);
    const [message, setMessage] = useState("");
    const [chatError, setChatError] = useState("");
    const [sendingChat, setSendingChat] = useState(false);
    const [newMessages, setNewMessages] = useState(0);
    // Task 13.6 — Auto-scroll and "New messages" indicator when scrolled up.
    const chatScrollRef = useRef(null);
    const [isChatScrolledUp, setIsChatScrolledUp] = useState(false);
    const [hasUnseenScrolledMessages, setHasUnseenScrolledMessages] = useState(false);
    const isChatScrolledUpRef = useRef(false);
    isChatScrolledUpRef.current = isChatScrolledUp;
    // Task 13.8 — Queue of messages sent while reconnecting so none are lost or duplicated.
    const pendingChatQueueRef = useRef([]);
    const [askForUsername, setAskForUsername] = useState(true);
    const [meetingPassword, setMeetingPassword] = useState("");
    const [passwordError, setPasswordError] = useState("");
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
    const [waitingMessage, setWaitingMessage] = useState("");
    const [duplicateTabWarning, setDuplicateTabWarning] = useState(false);
    // Task 6.5 — Automatic reconnect within 30s & "Connection lost" after 30s.
    const [reconnecting, setReconnecting] = useState(false);
    const [connectionLost, setConnectionLost] = useState(false);
    const hasJoinedRef = useRef(false);
    const reconnectTimerRef = useRef(null);
    // Guests keep the name on their pass; registered users start from their account name.
    const [username, setUsername] = useState(() =>
        guest?.displayName ||
        userData?.meetingPreferences?.defaultDisplayName ||
        userData?.name ||
        ""
    );
    const [nameError, setNameError] = useState("");
    // Name, password, and invite passcode as entered when the user clicked Join. Reconnects and
    // waiting-room admission resend these exact values: the server re-applies "(Guest)" / "(2)" labels.
    const joinParamsRef = useRef({ username: "", meetingPassword: "", invitePasscode: "" });

    const onJoinRejectedRef = useRef(onJoinRejected);
    onJoinRejectedRef.current = onJoinRejected;

    // NEW: Store participant names mapped to socket IDs
    const [participants, setParticipants] = useState({});
    const participantsRef = useRef(participants);
    participantsRef.current = participants;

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

    // Stops every local track, closes all peers, and disconnects the socket.
    const teardownCall = () => {
        clearReconnectTimer();
        hasJoinedRef.current = false;
        reclaimShareOnJoinRef.current = false;
        stopScreenShareRef.current?.({ notifyServer: false });
        closeAllPeerConnections();
        try {
            window.localStream?.getTracks().forEach(track => track.stop())
        } catch { /* ignore */ }
        try {
            localVideoref.current?.srcObject?.getTracks().forEach(track => track.stop())
        } catch { /* ignore */ }
        try {
            socketRef.current?.disconnect()
        } catch { /* ignore */ }
    };

    useEffect(() => {
        return () => {
            // Task 6.3 — Leaving this meeting (e.g. navigating to another meeting in the same tab)
            // cleanly records attendance leave and tears down all media & peer connections.
            if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
            disconnectSocket({ leaveCall: true });
            closeAllPeerConnections();
            try {
                window.localStream?.getTracks().forEach(track => track.stop())
            } catch { /* ignore */ }
            try {
                screenStreamRef.current?.getTracks().forEach(track => track.stop())
                screenStreamRef.current = null;
            } catch { /* ignore */ }
        }
    }, [disconnectSocket, closeAllPeerConnections]);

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

    const getPermissions = async () => {
        if (isInsecureMediaContext()) {
            setVideoAvailable(false);
            setAudioAvailable(false);
            setScreenAvailable(false);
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
            setScreenAvailable(isScreenShareSupported());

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
        if (video !== undefined && audio !== undefined) {
            if (skipNextGetUserMediaRef.current) {
                skipNextGetUserMediaRef.current = false;
                return;
            }
            getUserMedia();
        }
    }, [video, audio])

    // Attach carried-over stream once the in-call local <video> mounts.
    useEffect(() => {
        if (!askForUsername && localVideoref.current && window.localStream) {
            localVideoref.current.srcObject = window.localStream;
        }
    }, [askForUsername]);

    // Task 12.1 / 16.2 — Broadcast live mic, camera, and screen-share status (including stream id) whenever they change.
    useEffect(() => {
        if (askForUsername || !socketRef.current?.connected) return;
        socketRef.current.emit("media-status-update", {
            micOn: Boolean(audio),
            cameraOn: Boolean(video),
            screenSharing: Boolean(screen),
            screenStreamId: screen ? screenStreamId : null,
        });
    }, [audio, video, screen, screenStreamId, askForUsername, socketRef]);

    const getMedia = () => {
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

        // Listen-only mode uses a silent/black placeholder so peer connections still work cleanly.
        window.localStream = carriedTracks.length > 0
            ? new MediaStream(carriedTracks)
            : createPlaceholderStream();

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
        connectSocket();
    }

    // Replaces the local stream with a black/silent placeholder after a device track ends.
    const fallBackToPlaceholderStream = () => {
        try {
            localVideoref.current.srcObject.getTracks().forEach(track => track.stop())
        } catch (e) { console.log(e) }

        window.localStream = createPlaceholderStream()
        localVideoref.current.srcObject = window.localStream
    }

    const replaceLocalStream = (stream) => {
        try {
            window.localStream.getTracks().forEach(track => track.stop())
        } catch (e) { console.log(e) }

        window.localStream = stream
        localVideoref.current.srcObject = stream
        shareStreamWithPeers(window.localStream)
    }

    const getUserMediaSuccess = (stream) => {
        replaceLocalStream(stream)

        stream.getTracks().forEach(track => track.onended = () => {
            setVideo(false);
            setAudio(false);
            fallBackToPlaceholderStream()
            shareStreamWithPeers(window.localStream)
        })
    }

    const getUserMedia = () => {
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
                localVideoref.current.srcObject.getTracks().forEach(track => track.stop())
            } catch { /* ignore */ }
        }
    }

    // Task 16.2 / 16.4 / 16.5 — Send the shared screen (and optional tab/system audio) alongside the camera.
    const getDislayMediaSuccess = (stream) => {
        screenStreamRef.current = stream;
        const audioTracks = stream.getAudioTracks();
        const hasLiveAudio = audioTracks.some((t) => t.readyState === "live" && t.enabled);
        setScreenShareStream(stream);
        setScreenStreamId(stream.id);
        setScreenHasAudio(hasLiveAudio);
        setIsMirroringSelfTab(isSharingCurrentTab(stream));
        setScreen(true);
        applyScreenShareQuality(stream);
        addScreenStream(stream);

        audioTracks.forEach((audioTrack) => {
            audioTrack.onended = () => {
                const stillLive = stream.getAudioTracks().some((t) => t.readyState === "live" && t.enabled);
                setScreenHasAudio(stillLive);
            };
        });

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.onended = () => {
                stopScreenShareRef.current?.();
            };
        }
    };

    const handleVideo = () => {
        setVideo(!video);
    }

    const handleAudio = () => {
        if (!audio && !canUnmute) {
            pushNotice("The host has disabled unmuting.")
            return
        }
        setAudio(!audio)
    }

    // Task 16.1 — Verify screen-share permission with the server before opening the browser picker.
    const checkScreenShareRight = () =>
        new Promise((resolve) => {
            if (!socketRef.current?.connected) {
                resolve({ ok: false, code: "NOT_IN_MEETING", message: "You are not connected to this meeting." });
                return;
            }
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve({ ok: false, code: "TIMEOUT", message: "Could not verify screen sharing permission. Please try again." });
                }
            }, 5000);
            socketRef.current.emit("check-participant-right", "screenShare", (res) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(res || { ok: false });
            });
        });

    // Task 16.3 — Claim the single active-sharer slot on the server (first recorded wins; host/co-host may take over).
    const requestScreenShareStart = ({ streamId, hasAudio, takeover }) =>
        new Promise((resolve) => {
            if (!socketRef.current?.connected) {
                resolve({ ok: false, code: "NOT_IN_MEETING", message: "You are not connected to this meeting." });
                return;
            }
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve({ ok: false, code: "TIMEOUT", message: "Could not start screen sharing. Please try again." });
                }
            }, 5000);
            socketRef.current.emit("screen-share-start", { streamId, hasAudio, takeover }, (res) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(res || { ok: false });
            });
        });

    const handleScreen = async () => {
        if (screen) {
            stopScreenShare();
            return;
        }
        if (!isScreenShareSupported()) {
            setScreenAvailable(false);
            return;
        }
        if (!canShareScreen) {
            pushNotice("The host has disabled screen sharing.");
            return;
        }

        // Task 16.3 — Enforce one active sharer before opening the picker.
        let takeover = false;
        const currentSharer = roomStateRef.current?.activeSharer;
        if (currentSharer?.socketId && currentSharer.socketId !== socketIdRef.current) {
            const sharerName =
                participantsRef.current[currentSharer.socketId] ||
                currentSharer.displayName ||
                "Someone";
            if (!isPrivileged) {
                pushNotice(`${sharerName} is already sharing.`);
                return;
            }
            if (!window.confirm(`Stop ${sharerName}'s share and share yours?`)) {
                return;
            }
            takeover = true;
        }

        const rightCheck = await checkScreenShareRight();
        if (!rightCheck?.ok) {
            // The server emits "permission-denied" for disallowed rights; only show local notices for other errors.
            if (rightCheck?.code === "NOT_IN_MEETING" || rightCheck?.code === "TIMEOUT") {
                pushNotice(rightCheck.message);
            }
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } },
                audio: true,
            });
            const startRes = await requestScreenShareStart({
                streamId: stream.id,
                hasAudio: stream.getAudioTracks().length > 0,
                takeover,
            });
            if (!startRes?.ok) {
                stream.getTracks().forEach((track) => track.stop());
                if (startRes?.code === "ALREADY_SHARING" && startRes?.canTakeover) {
                    const sharerName = startRes.sharerName || "Someone";
                    pushNotice(`${sharerName} started sharing first. Click Share screen again to take over.`);
                } else if (startRes?.message && startRes?.code !== "SCREEN_SHARE_DISABLED") {
                    pushNotice(startRes.message);
                }
                return;
            }
            getDislayMediaSuccess(stream);
        } catch (err) {
            const kind = classifyDisplayMediaError(err);
            if (kind === "cancelled") return;
            if (kind === "denied") {
                setScreenShareBlockedOpen(true);
                return;
            }
            pushNotice("Could not start screen sharing. Please try again.");
        }
    };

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

    // Emits a host/co-host action and shows the server's refusal message if it fails.
    const emitHostAction = (event, payload, fallbackMessage, onSuccess) => {
        socketRef.current.emit(event, payload, (res) => {
            if (!res?.ok) {
                pushNotice(res?.message || fallbackMessage);
                return;
            }
            onSuccess?.(res);
        });
    };
    const NO_PERMISSION = "You don't have permission to do that.";

    // Task 7.5 — Host promotes a participant/guest to co-host or removes co-host status.
    // Task 7.6 — Host permanently hands hosting to a registered participant.
    const handleTransferHost = (targetSocketId) => {
        if (!isHost || !socketRef.current) return;
        const name = participants[targetSocketId] || "this participant";
        if (!window.confirm(`Make ${name} the host? They will get full host controls and you will no longer be host.`)) return;
        emitHostAction("transfer-host", { targetSocketId }, NO_PERMISSION);
    }

    const handleToggleCoHost = (targetSocketId, makeCoHost) => {
        if (!isHost || !socketRef.current) return;
        emitHostAction("set-cohost", { targetSocketId, makeCoHost }, NO_PERMISSION);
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
        emitHostAction("mute-participant", { targetSocketId }, NO_PERMISSION);
    };

    // Task 9.2 — Host/co-host invites a participant to unmute (microphones are never forced on).
    const handleAskToUnmute = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "participant";
        emitHostAction("ask-to-unmute", { targetSocketId }, NO_PERMISSION, () => {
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

    // Task 9.1 — Host/co-host mutes everyone except host & co-hosts, optionally disabling self-unmute.
    const handleMuteAll = () => {
        if (!isPrivileged || !socketRef.current) return;
        const disableSelfUnmute = muteAllPreventUnmute;
        setMuteAllModalOpen(false);
        setMuteAllPreventUnmute(false);
        emitHostAction("mute-all", { disableSelfUnmute }, NO_PERMISSION, (res) => {
            pushNotice(
                res.mutedCount > 0
                    ? `Muted ${res.mutedCount === 1 ? "1 participant" : `${res.mutedCount} participants`}.`
                    : "No participants to mute."
            );
        });
    };

    const openMuteAllModal = () => {
        setMuteAllPreventUnmute(false);
        setMuteAllModalOpen(true);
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
                } catch { /* ignore */ }
            });
        };

        silenceAudioTracks(window.localStream);
        if (payload?.muteScreenShareAudio) {
            silenceAudioTracks(screenStreamRef.current);
            setScreenHasAudio(false);
        }
        if (localVideoref.current?.srcObject && localVideoref.current.srcObject !== window.localStream) {
            silenceAudioTracks(localVideoref.current.srcObject);
        }

        setAudio(false);
    };

    // Task 9.3 — Host/co-host stops a participant's camera.
    const handleStopVideo = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        emitHostAction("stop-video", { targetSocketId }, NO_PERMISSION);
    };

    // Task 16.6 — Host/co-host stops another participant's screen share (co-hosts cannot stop the host).
    const handleStopScreenShare = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        emitHostAction("stop-screen-share", { targetSocketId }, NO_PERMISSION);
    };

    // Task 18.3 — Host/co-host lowers one hand or all of them.
    const handleLowerHand = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        emitHostAction("lower-hand", { targetSocketId }, NO_PERMISSION);
    };

    const handleLowerAllHands = () => {
        if (!isPrivileged || !socketRef.current) return;
        socketRef.current.emit("lower-all-hands", (res) => {
            if (!res?.ok) pushNotice(res?.message || NO_PERMISSION);
        });
    };

    // Task 9.3 — Host/co-host invites a participant to turn their camera on (never forced).
    const handleAskToStartVideo = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "participant";
        emitHostAction("ask-to-start-video", { targetSocketId }, NO_PERMISSION, () => {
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

    // Task 9.3 — Apply an incoming stop-video command from host/co-host immediately.
    const applyForceStopVideo = (payload) => {
        pushNotice(payload?.message || "The host stopped your video.");

        const stopVideoTracks = (stream) => {
            if (!stream?.getVideoTracks) return;
            stream.getVideoTracks().forEach((track) => {
                try {
                    track.enabled = false;
                    track.stop();
                } catch { /* ignore */ }
            });
        };
        stopVideoTracks(window.localStream);
        if (localVideoref.current?.srcObject && localVideoref.current.srcObject !== window.localStream) {
            stopVideoTracks(localVideoref.current.srcObject);
        }

        setVideo(false);
    };

    // Task 9.4 — Host/co-host removes a participant after confirmation.
    const handleRemoveParticipant = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "this participant";
        if (!window.confirm(`Remove ${name} from this meeting?`)) return;
        emitHostAction("remove-participant", { targetSocketId }, NO_PERMISSION, () => {
            pushNotice(`Removed ${name} from the meeting.`);
        });
    };

    // Task 9.5 — Host/co-host permanently bans a participant from this meeting code.
    const handleBanParticipant = (targetSocketId) => {
        if (!isPrivileged || !socketRef.current) return;
        const name = participants[targetSocketId] || "this participant";
        if (!window.confirm(`Ban ${name} from this meeting? They will be removed and permanently blocked from rejoining.`)) return;
        emitHostAction("ban-participant", { targetSocketId }, NO_PERMISSION, () => {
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
        emitHostAction("rename-participant", { targetSocketId, newName: trimmed }, "Could not rename participant.", (res) => {
            pushNotice(`Renamed participant to ${res.displayName}.`);
        });
    };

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

    // Task 9.6 / 9.10 — Lock and participant permission toggles share one live-saving handler.
    const [savingSettingKey, setSavingSettingKey] = useState(null);
    const handleToggleMeetingSetting = async (key) => {
        if (!isPrivileged || savingSettingKey) return;
        const defaultOn = !["isLocked", "waitingRoom", "muteOnEntry", "cameraOffOnEntry"].includes(key);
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

    // Task 16.2 / 16.3 / 16.4 — Stop only the screen-share tracks and remove them from peers; camera stays untouched.
    const stopScreenShare = ({ notifyServer = true } = {}) => {
        const activeScreen = screenStreamRef.current;
        screenStreamRef.current = null;
        if (activeScreen) {
            try {
                activeScreen.getTracks().forEach((track) => {
                    track.onended = null;
                    track.stop();
                });
            } catch { /* ignore */ }
        }
        setScreenShareStream(null);
        setScreenStreamId(null);
        setScreenHasAudio(false);
        setIsMirroringSelfTab(false);
        setScreen(false);
        removeScreenStream();
        if (notifyServer && socketRef.current?.connected) {
            socketRef.current.emit("screen-share-stop");
        }
    };
    const stopScreenShareRef = useRef(stopScreenShare);
    stopScreenShareRef.current = stopScreenShare;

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

    useEffect(() => {
        if (waitingMessage && waitingVideoRef.current && window.localStream) {
            waitingVideoRef.current.srcObject = window.localStream;
        }
    }, [waitingMessage]);

    const handleLeaveWaitingRoom = () => {
        try {
            socketRef.current?.emit("leave-waiting-room");
        } catch { /* ignore */ }
        handleEndCall();
    };

    const performLeaveCall = () => {
        clearReconnectTimer();
        hasJoinedRef.current = false;
        closeAllPeerConnections();
        try {
            socketRef.current?.emit("leave-call")
            socketRef.current?.disconnect()
        } catch { /* ignore */ }
        try {
            window.localStream?.getTracks().forEach(track => track.stop())
        } catch { /* ignore */ }
        try {
            screenStreamRef.current?.getTracks().forEach(track => track.stop())
            screenStreamRef.current = null;
        } catch { /* ignore */ }
        try {
            const tracks = localVideoref.current?.srcObject?.getTracks() || []
            tracks.forEach(track => track.stop())
        } catch { /* ignore */ }
        window.location.href = "/home"
    }

    // Task 9.9 — Host gets a Leave vs. End-for-all choice; everyone else leaves right away.
    const handleEndCall = () => {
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
            teardownCall();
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

    const setMessageDeliveryStatus = (msgId, deliveryStatus, onlyIfPending = false) => {
        setMessages((prev) =>
            prev.map((m) =>
                m.id === msgId && (!onlyIfPending || m.deliveryStatus === "pending")
                    ? { ...m, deliveryStatus }
                    : m
            )
        );
    };

    const deliverChatMessage = (msgId, trimmedText) => {
        if (!socketRef.current?.connected) {
            setMessageDeliveryStatus(msgId, "failed");
            return;
        }
        let settled = false;
        const timeoutId = setTimeout(() => {
            if (settled) return;
            settled = true;
            setMessageDeliveryStatus(msgId, "failed", true);
        }, 8000);

        socketRef.current.emit('chat-message', trimmedText, username, msgId, (res) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            setSendingChat(false);
            if (res?.ok) {
                setMessageDeliveryStatus(msgId, "sent");
            } else {
                setMessageDeliveryStatus(msgId, "failed");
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
    }, [reconnecting, askForUsername, socketRef]);

    const handleRetryMessage = (msgId) => {
        const target = messages.find((m) => m.id === msgId && m.deliveryStatus === "failed");
        if (!target) return;
        setChatError("");
        setMessageDeliveryStatus(msgId, "pending");
        if (!socketRef.current?.connected || reconnecting) {
            if (!pendingChatQueueRef.current.some((q) => q.id === msgId)) {
                pendingChatQueueRef.current.push({ id: msgId, data: target.data });
            }
            return;
        }
        deliverChatMessage(msgId, target.data);
    };

    const sendMessage = () => {
        const trimmed = message.trim();
        if (!canChat || !trimmed || sendingChat || !socketRef.current) return;
        if (trimmed.length > MAX_CHAT_LENGTH) {
            setChatError(`Message must be at most ${MAX_CHAT_LENGTH.toLocaleString()} characters.`);
            return;
        }
        setChatError("");
        const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const appendPendingMessage = () => {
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
        };

        // If reconnecting or temporarily disconnected, queue locally and send automatically on reconnect.
        if (reconnecting || !socketRef.current.connected) {
            setMessage("");
            appendPendingMessage();
            pendingChatQueueRef.current.push({ id: msgId, data: trimmed });
            return;
        }

        setSendingChat(true);
        setMessage("");
        appendPendingMessage();
        deliverChatMessage(msgId, trimmed);
    }

    const getJoinAccessToken = async () => {
        // Registered users prove identity with their access token (silently renewed if needed);
        // guests prove identity with their meeting pass.
        if (!userData || guest) return null;
        try {
            return await getAccessToken();
        } catch {
            return null;
        }
    };

    // Socket id of the last successful join; socketIdRef already holds the new id when we reconnect.
    const joinedSocketIdRef = useRef(null);
    const emitJoinCall = (accessToken, isReconnect) => {
        const { username: joinName, meetingPassword: joinPassword, invitePasscode: joinPasscode } = joinParamsRef.current;
        socketRef.current?.emit(
            'join-call',
            window.location.href,
            joinName,
            accessToken,
            guest?.token || null,
            {
                password: joinPassword,
                invitePasscode: joinPasscode,
                // Task 18.3 — Lets the server carry our raised hand over to the new connection.
                previousSocketId: isReconnect ? joinedSocketIdRef.current : null,
            },
            isReconnect
        )
    };

    // Ends the call locally after the server removed this user or ended the meeting.
    const exitMeeting = (rejection) => {
        teardownCall();
        setRoomState(EMPTY_ROOM_STATE);
        whiteboard.receivePresenter(null);
        setReconnecting(false);
        setConnectionLost(false);
        onJoinRejectedRef.current?.(rejection);
    };

    // Leaves the waiting room for a status screen (denied, expired).
    const exitWaitingRoom = (rejection) => {
        setWaitingMessage("");
        try {
            window.localStream?.getTracks().forEach(track => track.stop())
        } catch { /* ignore */ }
        onJoinRejectedRef.current?.(rejection);
    };

    // Listeners are attached once per connection; useMeetingSocket dispatches to this render's handlers.
    bindHandlers({
        'signal': handleSignal,

        'meeting-settings-updated': (payload) => applySettingsUpdate(payload),

        // Task 21.1 — Current settings on join, in case they changed since the pre-join screen loaded.
        'meeting-settings': (payload) => {
            if (payload?.settings) setMeetingSettings(payload.settings)
        },

        'chat-blocked': (text) => {
            pushNotice(text || "The host has disabled chat.")
        },

        'permission-denied': (payload) => {
            pushNotice(payload?.message || "You don't have permission to do that.")
        },

        'meeting-notice': (payload) => {
            if (payload?.message) pushNotice(payload.message)
        },

        // Task 19.1 — Sent to everyone, including the sender, so all screens show the same thing.
        'reaction': ({ socketId, reaction } = {}) => {
            const name = socketId === socketIdRef.current ? "You" : participantsRef.current[socketId] || "Someone";
            showReaction({ socketId, reaction, name });
        },

        // Task 20.1 — Sent to host and co-hosts on join, on role change and after every poll change.
        'polls-updated': (payload) => {
            setPolls(Array.isArray(payload?.polls) ? payload.polls : [])
        },

        // Task 21.1 — This session's questions, sent on join and after every change.
        'questions-updated': (payload) => {
            setQuestions(Array.isArray(payload?.questions) ? payload.questions : [])
        },

        // Task 20.2 — This person's own vote, sent on join and whenever they vote from any tab.
        'own-vote': (payload) => {
            if (payload?.pollId) setOwnVote({ pollId: payload.pollId, optionIds: payload.optionIds ?? null })
        },

        // Task 20.3 — Live counts. Names are only ever sent to host and co-hosts.
        'poll-results': (payload) => {
            if (payload?.pollId) setPollResults(payload)
        },

        // Task 18.3 — Host/co-host lowered this participant's hand; room-state already updated the button and badges.
        'hand-lowered': (payload) => {
            pushNotice(payload?.message || "The host lowered your hand.")
        },

        // Task 9.1 — Host/co-host muted this participant (or Mute all).
        'force-muted': (payload) => applyForceMute(payload),

        // Task 9.2 — Host/co-host asked this participant to unmute (never forces mic on).
        'unmute-requested': (payload) => {
            setUnmutePrompt(payload || { message: "The host would like you to unmute." })
        },

        // Task 9.3 — Host/co-host stopped this participant's video.
        'force-video-stopped': (payload) => applyForceStopVideo(payload),

        // Task 9.3 — Host/co-host asked this participant to start video (never forces camera on).
        'start-video-requested': (payload) => {
            setStartVideoPrompt(payload || { message: "The host would like you to start your video." })
        },

        // Task 9.4 — Participant was removed by host/co-host; stop media & show removed screen immediately.
        'participant-removed': (payload) => {
            exitMeeting({
                code: payload?.code || "REMOVED",
                message: payload?.message || "You were removed by the host.",
            })
        },

        // Task 7.4 — Immediate role badge updates and role-change notices.
        'role-updated': (payload) => {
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
        },

        'meeting-ended': () => {
            exitMeeting({
                code: "MEETING_ENDED",
                message: "The host ended the meeting.",
            })
        },

        'join-rejected': (payload) => {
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
            } catch { /* ignore */ }
            onJoinRejectedRef.current?.(payload)
        },

        'waiting-room': (payload) => {
            setWaitingMessage(payload?.message || "The host will let you in soon.")
        },

        // Task 8.1 — Live host/co-host presence update while waiting.
        'waiting-room-status': (payload) => {
            if (payload?.message) {
                setWaitingMessage(payload.message)
            }
        },

        // Task 8.2 — Arrival alerts and waiting count badge (host & co-hosts only).
        'waiting-room-updated': (payload) => {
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
        },

        // Task 8.2 / 8.4 — Admitted from the waiting room; immediately join the call.
        'waiting-room-admitted': async () => {
            setWaitingMessage("")
            const accessToken = await getJoinAccessToken()
            emitJoinCall(accessToken, false)
        },

        // Task 8.7 — Nobody admitted or denied within 10 minutes.
        'waiting-room-expired': (payload) => {
            exitWaitingRoom({
                code: "WAITING_ROOM_EXPIRED",
                message: payload?.message || "No one responded. Please try again later.",
            })
        },

        // Task 8.3 / 8.5 — Denied from waiting room.
        'waiting-room-denied': (payload) => {
            exitWaitingRoom({
                code: "WAITING_ROOM_DENIED",
                message: payload?.title || "The host didn't let you in",
                customMessage: payload?.message || "",
                retryAfterMs: payload?.retryAfterMs || 60000,
            })
        },

        'self-info': (payload) => {
            hasJoinedRef.current = true
            joinedSocketIdRef.current = socketIdRef.current
            clearReconnectTimer()
            setReconnecting(false)
            setConnectionLost(false)
            if (payload?.displayName) {
                setUsername(payload.displayName)
            }
            if (payload?.role) {
                setMyRole(payload.role)
            }
            notes.catchUp()
            whiteboard.catchUp()
        },

        'notes-changed': (change) => notes.receive(change),

        'stroke-drawn': (stroke) => whiteboard.receiveStroke(stroke),
        'stroke-preview': (preview) => whiteboard.receivePreview(preview),
        'strokes-changed': (payload) => whiteboard.receiveChange(payload),
        'whiteboard-cleared': (payload) => whiteboard.receiveCleared(payload),
        'whiteboard-view': (payload) => whiteboard.receiveView(payload),
        // Our own board stays open, so nobody is interrupted while drawing.
        'whiteboard-closed': ({ socketId } = {}) => {
            if (whiteboardOpen) pushNotice(`${participantsRef.current[socketId] || "The host"} closed the whiteboard`);
        },

        'chat-message': addMessage,

        // Task 16.3 — Host/co-host took over screen sharing (or stopped our share).
        'screen-share-stopped': (payload) => {
            stopScreenShare({ notifyServer: false });
            pushNotice(payload?.message || "Your screen share was stopped.");
        },

        // Task P.2 — Receive live room state snapshot on join, reconnect, or state updates.
        'room-state': (snapshot) => {
            if (!snapshot || typeof snapshot !== "object") return;
            const raisedHands = Array.isArray(snapshot.raisedHands) ? snapshot.raisedHands : [];
            setRoomState({
                activeSharer: snapshot.activeSharer ?? null,
                spotlight: snapshot.spotlight ?? null,
                raisedHands,
                activePoll: snapshot.activePoll ?? null,
                // Task 22.1 — Converted to this device's clock, which may differ from the server's.
                timer: snapshot.timer
                    ? {
                        ...snapshot.timer,
                        endsAt: snapshot.timer.endsAt === null
                            ? null
                            : Date.now() + (snapshot.timer.endsAt - snapshot.serverNow),
                    }
                    : null,
                agenda: Array.isArray(snapshot.agenda) ? snapshot.agenda : [],
                whiteboardPresenter: snapshot.whiteboardPresenter ?? null,
            });
            whiteboard.receivePresenter(snapshot.whiteboardPresenter);
            noteRaisedHands(raisedHands, myRoleRef.current === "host" || myRoleRef.current === "cohost");
        },

        // Task 13.8 — Receive the latest 200 messages when joining late or reconnecting.
        'chat-history': (history) => {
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
        },

        'user-left': (id) => {
            const departingName = participantsRef.current[id];
            if (id !== socketIdRef.current && departingName) {
                queuePresenceNotice("left", departingName);
            }
            // Task 17.6 — Clear local pin if the pinned person leaves.
            if (pinnedTileRef.current?.socketId === id) {
                setPinnedTile(null);
                pushNotice(`${departingName || "Participant"} left, so they were unpinned.`);
            }
            removeRemoteVideo(id)
            whiteboard.peerLeft(id)
            const withoutId = (prev) => {
                const updated = { ...prev };
                delete updated[id];
                return updated;
            };
            setParticipants(withoutId)
            setParticipantRoles(withoutId)
            setParticipantMediaStatus(withoutId)
        },

        'participant-info': (id, name) => {
            setParticipants((prev) => ({ ...prev, [id]: name }))
        },

        'disconnect': (reason) => {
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
                } catch { /* ignore */ }
                // Task 16.8 — The grace window is over, so release the screen track instead of leaving it live.
                reclaimShareOnJoinRef.current = false
                stopScreenShareRef.current?.({ notifyServer: false })
                closeAllPeerConnections()
                resetRemoteVideos()
            }, 30000)
        },

        'connect': async () => {
            const isReconnect = hasJoinedRef.current
            resetKnownHands()
            if (isReconnect) {
                clearReconnectTimer()
                setReconnecting(false)
                // Task 16.8 — The server cleared us as sharer when the socket dropped; keep a still-live share and re-claim it after rejoining.
                const shareStillLive = Boolean(
                    screenStreamRef.current?.getVideoTracks().some((t) => t.readyState === "live")
                )
                reclaimShareOnJoinRef.current = shareStillLive
                if (!shareStillLive && screenStreamRef.current) {
                    stopScreenShareRef.current?.({ notifyServer: false })
                }
                closeAllPeerConnections({ keepScreen: shareStillLive })
                resetRemoteVideos()
            }
            const accessToken = await getJoinAccessToken()
            emitJoinCall(accessToken, isReconnect)
        },

        'media-status-updated': ({ socketId, status } = {}) => {
            if (!socketId || !status) return;
            // Task 16.8 — Drop the old screen tile right away so no frozen frame lingers while renegotiation catches up.
            const prevScreenId = participantMediaStatusRef.current[socketId]?.screenStreamId;
            if (prevScreenId && (!status.screenSharing || status.screenStreamId !== prevScreenId)) {
                removeRemoteStream(socketId, prevScreenId);
                if (pinnedTileRef.current?.isScreenShare && pinnedTileRef.current.socketId === socketId) {
                    setPinnedTile(null);
                }
            }
            setParticipantMediaStatus((prev) => ({ ...prev, [socketId]: status }));
        },

        'user-joined': (id, clients, allParticipants, allRoles, allGuestFlags, allMediaStatus, allAvatars) => {
            if (allGuestFlags) {
                setGuestFlags(allGuestFlags)
            }
            if (allMediaStatus) {
                setParticipantMediaStatus((prev) => ({ ...prev, ...allMediaStatus }))
            }
            if (allAvatars) {
                setParticipantAvatars((prev) => ({ ...prev, ...allAvatars }))
            }
            if (allParticipants) {
                setParticipants((prev) => ({ ...prev, ...allParticipants }))
            }
            if (allRoles) {
                setParticipantRoles(allRoles)
            }
            if (id === socketIdRef.current) {
                socketRef.current.emit("media-status-update", mediaStateRef.current);
                if (reclaimShareOnJoinRef.current) {
                    reclaimShareOnJoinRef.current = false;
                    const liveScreen = screenStreamRef.current;
                    if (liveScreen) {
                        requestScreenShareStart({
                            streamId: liveScreen.id,
                            hasAudio: liveScreen.getAudioTracks().length > 0,
                            takeover: false,
                        }).then((res) => {
                            if (res?.ok || screenStreamRef.current !== liveScreen) return;
                            stopScreenShareRef.current?.({ notifyServer: false });
                            pushNotice("Your screen share ended while you were reconnecting.");
                        });
                    }
                }
            } else {
                const joinedName = allParticipants?.[id];
                if (joinedName) {
                    queuePresenceNotice("joined", joinedName);
                }
            }
            handleUserJoined(id, clients)
        },
    });

    const connect = () => {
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
        } catch { /* ignore */ }
        closeAllPeerConnections();

        joinParamsRef.current = { username, meetingPassword, invitePasscode: activeInvitePasscode };

        // Start webcam + WebRTC + single socket connection.
        getMedia();
    }

    const handleRejoinAfterDrop = () => {
        setConnectionLost(false);
        setReconnecting(false);
        hasJoinedRef.current = false;
        connect();
    };

    const needsPassword = hasMeetingPassword && !isPrivileged && !activeInvitePasscode;
    const selfMediaStatus = { micOn: Boolean(audio), cameraOn: Boolean(video), screenSharing: Boolean(screen) };
    const participantCount = Math.max(1, Object.keys(participants).length);
    const inCall = !askForUsername && !connectionLost && !waitingMessage;
    // The whiteboard isn't a side panel; it takes its own place beside the video.
    const sidePanelOpen = showParticipants || showModal || Boolean(openTool && !whiteboardOpen) || (isPrivileged && showHostControls);

    // Task 18.1 — The server's room state decides whose hand is up; rapid repeats are ignored there.
    const raisedHandIds = new Set(roomState.raisedHands.map((entry) => entry.socketId));
    const handRaised = raisedHandIds.has(socketIdRef.current);
    // Task 18.2 — Names for the grouped host notice, in queue order.
    const handAlertNames = inCall && isPrivileged
        ? alertedHandsIn(roomState.raisedHands).map((hand) => participants[hand.socketId] || "Someone")
        : [];
    const handleViewHands = () => {
        dismissHandAlert();
        setParticipantSearch("");
        setShowParticipants(true);
        setModal(false);
        setShowHostControls(false);
        setOpenTool(null);
    };
    const openToolPanel = (tool) => {
        setOpenTool(tool);
        setModal(false);
        setShowParticipants(false);
        setShowHostControls(false);
    };
    const handleOpenPolls = () => {
        // A poll waiting for a vote, or new final results, come before a half-written one, which is kept for later.
        if (needsVote || showPollAlert) showPollList();
        openToolPanel("polls");
    };
    // Task 22.1 — For the timer and agenda. Resolves to the server's answer, so the panel can show why a change
    // was refused.
    const sendToolChange = async (event, payload) => {
        if (!socketRef.current?.connected) {
            return { ok: false, message: "You're offline. Try again once you're reconnected." };
        }
        try {
            return await socketRef.current.timeout(8000).emitWithAck(event, payload);
        } catch {
            return { ok: false, message: "Something went wrong. Please try again." };
        }
    };
    const handleToggleHand = () => {
        if (!inCall || !socketRef.current?.connected) return;
        socketRef.current.emit("set-hand", { raised: !handRaised }, (res) => {
            if (!res?.ok && res?.code !== "RATE_LIMITED") {
                pushNotice(res?.message || "Could not update your raised hand.");
            }
        });
    };
    const handleReact = (reaction) => {
        if (!inCall || !canReact || !socketRef.current?.connected) return;
        socketRef.current.emit("send-reaction", { reaction });
    };
    const toggleHandRef = useRef(handleToggleHand);
    toggleHandRef.current = handleToggleHand;

    useEffect(() => {
        const onKeyDown = (e) => {
            if (!e.altKey || e.ctrlKey || e.metaKey) return;
            const key = e.key.toLowerCase();
            // macOS types a symbol for Option+Y, so fall back to the physical key there.
            if (key !== "y" && !(e.code === "KeyY" && !/^[a-z]$/.test(key))) return;
            e.preventDefault();
            if (!e.repeat) toggleHandRef.current();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, []);

    const meetingSettingsProps = {
        meetingCode,
        meetingTitle: initialPreview?.title || "LoopTalk Meeting",
        settings: meetingSettings,
        hasPassword: hasMeetingPassword,
        isHost,
        onSaved: (meeting) => {
            setMeetingSettings(meeting.settings);
            setHasMeetingPassword(Boolean(meeting.hasPassword));
        },
    };

    return (
        <div
            ref={meetingRootRef}
            className={`bg-slate-950 flex flex-col ${inCall ? "h-screen overflow-hidden" : "min-h-screen"}`}
        >
            {reconnecting && <ReconnectingBanner />}
            {!askForUsername && screen && (
                <PresenterBanner
                    hasAudio={screenHasAudio}
                    isMirroringSelfTab={isMirroringSelfTab}
                    onStop={() => stopScreenShare()}
                />
            )}
            {duplicateTabWarning && (
                <DuplicateTabBanner
                    onLeave={handleEndCall}
                    onDismiss={() => setDuplicateTabWarning(false)}
                />
            )}
            {askForUsername ? (
                <PreJoinScreen
                    preview={initialPreview}
                    isGuest={Boolean(guest)}
                    isPrivileged={isPrivileged}
                    canRename={canRename}
                    waitingRoomOn={Boolean(meetingSettings.waitingRoom)}
                    username={username}
                    fallbackName={userData?.name}
                    nameError={nameError}
                    onUsernameChange={(value) => {
                        setUsername(value);
                        if (nameError) setNameError("");
                    }}
                    needsPassword={needsPassword}
                    meetingPassword={meetingPassword}
                    passwordMessage={passwordCountdownMessage || passwordError}
                    passwordBlocked={hasMeetingPassword && !isPrivileged && passwordRemainingMs > 0}
                    onMeetingPasswordChange={(value) => {
                        setMeetingPassword(value);
                        if (passwordError) setPasswordError("");
                    }}
                    joinDisabled={
                        mediaInsecure ||
                        !previewReady ||
                        !username.trim() ||
                        (needsPassword && !meetingPassword.trim())
                    }
                    previewReady={previewReady}
                    onJoin={connect}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onBackHome={stopAllLocalPreviewTracks}
                    localVideoRef={localVideoref}
                    media={{
                        mediaInsecure,
                        videoAvailable,
                        audioAvailable,
                        previewCameraOn,
                        previewCameraBusy,
                        previewMicOn,
                        previewMicBusy,
                        previewMicLevel,
                        cameraIssue,
                        micIssue,
                        retryingMedia,
                        deviceNotice,
                        onToggleCamera: handleTogglePreviewCamera,
                        onToggleMic: handleTogglePreviewMic,
                        onRetryMedia: handleRetryMedia,
                    }}
                    devices={{
                        speakerSelectionSupported,
                        cameras,
                        microphones,
                        speakers,
                        selectedCameraId,
                        selectedMicId,
                        selectedSpeakerId,
                        onSelectCamera: handleSelectCamera,
                        onSelectMic: handleSelectMic,
                        onSelectSpeaker: handleSelectSpeaker,
                        testingSpeaker,
                        onTestSpeaker: handleTestSpeaker,
                    }}
                />
            ) : connectionLost ? (
                <ConnectionLostScreen onRejoin={handleRejoinAfterDrop} onBackHome={handleEndCall} />
            ) : waitingMessage ? (
                <WaitingRoomScreen
                    title={initialPreview?.title}
                    message={waitingMessage}
                    username={username}
                    videoRef={waitingVideoRef}
                    onLeave={handleLeaveWaitingRoom}
                />
            ) : (
                <div className="relative flex-1 min-h-0 flex flex-col">
                    {showModal && (
                        <ChatPanel
                            messages={messages}
                            selfId={socketIdRef.current}
                            showSystemMessages={showSystemMessages}
                            onToggleSystemMessages={() => setShowSystemMessages((prev) => !prev)}
                            onClose={() => {
                                setModal(false);
                                setNewMessages(0);
                            }}
                            scrollRef={chatScrollRef}
                            onScroll={handleChatScroll}
                            showNewMessagesButton={isChatScrolledUp && hasUnseenScrolledMessages}
                            onScrollToBottom={scrollChatToBottom}
                            chatError={chatError}
                            message={message}
                            onMessageChange={(value) => {
                                setMessage(value);
                                if (chatError) setChatError("");
                            }}
                            canChat={canChat}
                            sendingChat={sendingChat}
                            onSend={sendMessage}
                            onRetry={handleRetryMessage}
                        />
                    )}

                    {showParticipants && (
                        <ParticipantPanel
                            participants={participants}
                            participantRoles={participantRoles}
                            guestFlags={guestFlags}
                            participantAvatars={participantAvatars}
                            participantMediaStatus={participantMediaStatus}
                            self={{
                                id: socketIdRef.current,
                                role: myRole,
                                isGuest: Boolean(guest),
                                avatar: userData?.avatar,
                                status: selfMediaStatus,
                            }}
                            isHost={isHost}
                            isCoHost={isCoHost}
                            isPrivileged={isPrivileged}
                            waitingList={waitingList}
                            waitingNow={waitingNow}
                            search={participantSearch}
                            onSearchChange={setParticipantSearch}
                            onClose={() => setShowParticipants(false)}
                            spotlightSocketId={roomState.spotlight?.socketId || null}
                            raisedHandIds={raisedHandIds}
                            handQueue={roomState.raisedHands}
                            onOpenMuteAll={openMuteAllModal}
                            onCopyInvite={handleCopyMeetingInvite}
                            meetingSettings={meetingSettings}
                            savingSettingKey={savingSettingKey}
                            onToggleSetting={handleToggleMeetingSetting}
                            onAdmitWaiting={handleAdmitWaiting}
                            onAdmitAllWaiting={handleAdmitAllWaiting}
                            onDenyWaiting={handleDenyWaiting}
                            actions={{
                                onMute: handleMuteParticipant,
                                onAskToUnmute: handleAskToUnmute,
                                onStopVideo: handleStopVideo,
                                onStopScreenShare: handleStopScreenShare,
                                onSetSpotlight: handleSetSpotlight,
                                onRemoveSpotlight: handleRemoveSpotlight,
                                onLowerHand: handleLowerHand,
                                onLowerAllHands: handleLowerAllHands,
                                onAskToStartVideo: handleAskToStartVideo,
                                onRename: handleRenameParticipant,
                                onToggleCoHost: handleToggleCoHost,
                                onTransferHost: handleTransferHost,
                                onRemove: handleRemoveParticipant,
                                onBan: handleBanParticipant,
                            }}
                        />
                    )}

                    {isPrivileged && showHostControls && (
                        <HostControlsPanel
                            meetingSettings={meetingSettings}
                            savingSettingKey={savingSettingKey}
                            onToggleSetting={handleToggleMeetingSetting}
                            onCopyInvite={handleCopyMeetingInvite}
                            onOpenMuteAll={openMuteAllModal}
                            onClose={() => setShowHostControls(false)}
                        />
                    )}

                    {openTool === "menu" && (
                        <MeetingToolsPanel
                            canManage={isPrivileged}
                            pollNeedsVote={needsVote}
                            onOpenPolls={handleOpenPolls}
                            questionCount={questionsPanelProps.questions.length}
                            onOpenQuestions={() => openToolPanel("questions")}
                            timer={roomState.timer}
                            onOpenTimer={() => openToolPanel("timer")}
                            canEditNotes={canEditNotes}
                            onOpenNotes={() => openToolPanel("notes")}
                            canDraw={canDraw}
                            whiteboardLive={whiteboardLive}
                            onOpenWhiteboard={() => openToolPanel("whiteboard")}
                            onClose={() => setOpenTool(null)}
                        />
                    )}

                    {openTool === "polls" && (
                        <PollsPanel
                            {...pollsPanelProps}
                            onBack={() => setOpenTool("menu")}
                            onClose={() => setOpenTool(null)}
                        />
                    )}

                    {openTool === "questions" && (
                        <QuestionsPanel
                            {...questionsPanelProps}
                            onBack={() => setOpenTool("menu")}
                            onClose={() => setOpenTool(null)}
                        />
                    )}

                    {openTool === "timer" && (
                        <TimerPanel
                            timer={roomState.timer}
                            canManage={isPrivileged}
                            soundMuted={timerSoundMuted}
                            onToggleSound={handleToggleTimerSound}
                            onSend={sendToolChange}
                            onBack={() => setOpenTool("menu")}
                            onClose={() => setOpenTool(null)}
                        />
                    )}

                    {openTool === "notes" && (
                        <NotesPanel
                            notes={notes}
                            agenda={roomState.agenda}
                            canManage={isPrivileged}
                            canEdit={canEditNotes}
                            onSend={sendToolChange}
                            onBack={() => setOpenTool("menu")}
                            onClose={() => setOpenTool(null)}
                        />
                    )}

                    <div className="relative flex-1 min-h-0 flex flex-col bg-[#131314]">
                        <MeetingHeader
                            meetingCode={meetingCode}
                            title={initialPreview?.title}
                            participantCount={participantCount}
                            previewPeople={Object.entries(participants).map(([id, name]) => ({
                                id,
                                name,
                                avatar: id === socketIdRef.current ? userData?.avatar : participantAvatars[id],
                            }))}
                            waitingCount={isPrivileged ? waitingList.length : 0}
                            handCount={isPrivileged ? roomState.raisedHands.length : 0}
                            participantsOpen={showParticipants}
                            timer={roomState.timer}
                            onOpenTimer={() => openToolPanel("timer")}
                            onCopyInvite={handleCopyMeetingInvite}
                            onToggleParticipants={() => {
                                setShowParticipants((prev) => !prev);
                                if (!showParticipants) {
                                    setModal(false);
                                    setShowHostControls(false);
                                    setOpenTool(null);
                                }
                            }}
                        />
                        {highlightedQuestion && (
                            <HighlightedQuestion
                                question={highlightedQuestion}
                                canManage={isPrivileged}
                                panelOpen={sidePanelOpen}
                                onClear={() => setHighlighted(highlightedQuestion.id, false, pushNotice)}
                            />
                        )}
                        <div className={`flex-1 min-h-0 flex flex-col ${whiteboardOpen ? "lg:flex-row" : ""}`}>
                            {whiteboardOpen && (
                                <WhiteboardPanel
                                    board={whiteboard}
                                    meetingCode={meetingCode}
                                    names={participants}
                                    canDraw={canDraw}
                                    canClear={isPrivileged}
                                    onBack={() => setOpenTool("menu")}
                                    onClose={() => setOpenTool(null)}
                                />
                            )}
                            <div className={`flex-1 min-w-0 min-h-0 flex flex-col ${whiteboardOpen ? "lg:flex-none lg:w-72" : ""}`}>
                                <VideoStage
                                    videos={videos}
                                    participants={participants}
                                    participantMediaStatus={participantMediaStatus}
                                    participantAvatars={participantAvatars}
                                    participantRoles={participantRoles}
                                    guestFlags={guestFlags}
                                    localVideoRef={localVideoref}
                                    self={{
                                        id: socketIdRef.current,
                                        name: username,
                                        avatar: userData?.avatar,
                                        role: myRole,
                                        isGuest: Boolean(guest),
                                        ...selfMediaStatus,
                                    }}
                                    canRename={canRename}
                                    onRenameSelf={handleRenameSelf}
                                    isPrivileged={isPrivileged}
                                    isHost={isHost}
                                    onStopScreenShare={handleStopScreenShare}
                                    layout={layout}
                                    activeSpeakerId={activeSpeakerId}
                                    speakingIds={speakingIds}
                                    raisedHandIds={raisedHandIds}
                                    reactions={hideReactions ? [] : tileReactions}
                                    tilesPerPage={tilesPerPage}
                                    hideNoVideo={hideNoVideo}
                                    pinnedKey={pinnedTile?.key || null}
                                    onTogglePin={handleTogglePin}
                                    spotlightSocketId={roomState.spotlight?.socketId || null}
                                    spotlightDismissed={spotlightDismissed}
                                    onExitSpotlight={() => setDismissedSpotlightKey(currentSpotlightKey)}
                                    onSetSpotlight={handleSetSpotlight}
                                    onRemoveSpotlight={handleRemoveSpotlight}
                                    hideSelfView={hideSelfView}
                                    onShowSelfView={() => setHideSelfView(false)}
                                    mirrorSelfView={mirrorSelfView}
                                    onHideSelfView={() => setHideSelfView(true)}
                                    onToggleMirrorSelfView={() => setMirrorSelfView((prev) => !prev)}
                                    minimized={meetingMinimized}
                                    onRestoreMinimized={() => setMeetingMinimized(false)}
                                    panelOpen={sidePanelOpen}
                                    besideWhiteboard={whiteboardOpen}
                                />
                            </div>
                        </div>

                        {!hideReactions && <ScreenReactions reactions={screenReactions} />}

                        {screen && !whiteboardOpen && <ScreenSharePreview stream={screenShareStream} />}

                        <ControlBar
                            micOn={Boolean(audio)}
                            cameraOn={Boolean(video)}
                            screenSharing={Boolean(screen)}
                            screenAvailable={screenAvailable}
                            canUnmute={canUnmute}
                            canShareScreen={canShareScreen}
                            onToggleVideo={handleVideo}
                            onToggleAudio={handleAudio}
                            onToggleScreen={handleScreen}
                            handRaised={handRaised}
                            onToggleHand={handleToggleHand}
                            canReact={canReact}
                            onReact={handleReact}
                            onEndCall={handleEndCall}
                            chatOpen={showModal}
                            unreadCount={newMessages}
                            onToggleChat={() => {
                                setModal(!showModal);
                                setShowParticipants(false);
                                setShowHostControls(false);
                                setOpenTool(null);
                                setNewMessages(0);
                            }}
                            layout={layout}
                            onChangeLayout={handleChangeLayout}
                            tilesPerPage={tilesPerPage}
                            onChangeTilesPerPage={handleChangeTilesPerPage}
                            hideNoVideo={hideNoVideo}
                            onToggleHideNoVideo={handleToggleHideNoVideo}
                            hideReactions={hideReactions}
                            onToggleHideReactions={handleToggleHideReactions}
                            hideSelfView={hideSelfView}
                            onToggleHideSelfView={() => setHideSelfView((prev) => !prev)}
                            mirrorSelfView={mirrorSelfView}
                            onToggleMirrorSelfView={() => setMirrorSelfView((prev) => !prev)}
                            onMinimizeMeeting={() => setMeetingMinimized((prev) => !prev)}
                            isFullscreen={isMeetingFullscreen}
                            onToggleFullscreen={handleToggleMeetingFullscreen}
                            isPrivileged={isPrivileged}
                            meetingSettings={meetingSettings}
                            hostControlsOpen={showHostControls}
                            onToggleHostControls={() => {
                                setShowHostControls((prev) => !prev);
                                if (!showHostControls) {
                                    setModal(false);
                                    setShowParticipants(false);
                                    setOpenTool(null);
                                }
                            }}
                            meetingToolsOpen={Boolean(openTool)}
                            onToggleMeetingTools={() => (openTool ? setOpenTool(null) : openToolPanel("menu"))}
                            pollNeedsVote={needsVote}
                            whiteboardLive={whiteboardLive && !whiteboardOpen}
                            onOpenSettings={() => setInCallSettingsOpen(true)}
                        />
                    </div>
                </div>
            )}

            {isPrivileged && waitingAlert && waitingList.length > 0 && (
                <WaitingRoomAlert
                    alert={waitingAlert}
                    waitingCount={waitingList.length}
                    onAdmit={() => handleAdmitWaiting(waitingAlert.socketId)}
                    onView={() => {
                        setWaitingAlert(null);
                        setShowParticipants(true);
                        setModal(false);
                        setOpenTool(null);
                    }}
                    onDismiss={() => setWaitingAlert(null)}
                />
            )}

            <NoticeStack notices={notices}>
                {inCall && showPollAlert && (
                    <PollAlert
                        question={roomState.activePoll.question}
                        isEnded={hasFinalResults}
                        onOpen={handleOpenPolls}
                        onDismiss={dismissPollAlert}
                    />
                )}
                {inCall && showWhiteboardAlert && (
                    <WhiteboardAlert
                        name={participants[whiteboardPresenter.socketId] || "The host"}
                        onOpen={() => openToolPanel("whiteboard")}
                        onDismiss={() => setSeenWhiteboardSince(whiteboardSince)}
                    />
                )}
                {handAlertNames.length > 0 && (
                    <HandAlert names={handAlertNames} onView={handleViewHands} onDismiss={dismissHandAlert} />
                )}
            </NoticeStack>

            {isHost && hostLeaveModalOpen && (
                <HostLeaveDialog
                    eligibleNewHosts={Object.entries(participants).filter(
                        ([id]) => id !== socketIdRef.current && !guestFlags[id]
                    )}
                    selectedNewHostId={selectedNewHostId}
                    onSelectNewHost={setSelectedNewHostId}
                    busy={hostLeaveBusy}
                    onEndForAll={handleEndMeetingForAll}
                    onLeave={handleHostLeaveOnly}
                    onClose={() => setHostLeaveModalOpen(false)}
                />
            )}

            {startVideoPrompt && (
                <ConsentDialog
                    titleId="start-video-prompt-title"
                    title="Start your video?"
                    message={startVideoPrompt.message || "The host would like you to start your video."}
                    declineLabel="Decline"
                    acceptLabel="Start video"
                    onDecline={() => setStartVideoPrompt(null)}
                    onAccept={handleAcceptStartVideoPrompt}
                />
            )}

            {unmutePrompt && (
                <ConsentDialog
                    titleId="unmute-prompt-title"
                    title="Unmute your microphone?"
                    message={unmutePrompt.message || "The host would like you to unmute."}
                    declineLabel="Stay muted"
                    acceptLabel="Unmute"
                    onDecline={() => setUnmutePrompt(null)}
                    onAccept={handleAcceptUnmutePrompt}
                />
            )}

            {screenShareBlockedOpen && (
                <ScreenShareBlockedDialog onClose={() => setScreenShareBlockedOpen(false)} />
            )}

            {isPrivileged && muteAllModalOpen && (
                <MuteAllDialog
                    preventUnmute={muteAllPreventUnmute}
                    onPreventUnmuteChange={setMuteAllPreventUnmute}
                    onConfirm={handleMuteAll}
                    onClose={() => setMuteAllModalOpen(false)}
                />
            )}

            <InCallSettingsModal
                isOpen={inCallSettingsOpen}
                onClose={() => setInCallSettingsOpen(false)}
                isPrivileged={isPrivileged}
                meetingSettings={meetingSettings}
                savingSettingKey={savingSettingKey}
                onToggleSetting={handleToggleMeetingSetting}
                passwordControls={isPrivileged ? <MeetingSettingsPanel embedded isOpen {...meetingSettingsProps} /> : null}
                mirrorSelfView={mirrorSelfView}
                onToggleMirrorSelfView={() => setMirrorSelfView((prev) => !prev)}
                devices={{
                    cameras,
                    microphones,
                    speakers,
                    selectedCameraId,
                    selectedMicId,
                    selectedSpeakerId,
                    onSelectCamera: handleSelectCamera,
                    onSelectMic: handleSelectMic,
                    onSelectSpeaker: handleSelectSpeaker,
                    speakerSelectionSupported,
                    testingSpeaker,
                    onTestSpeaker: handleTestSpeaker,
                }}
            />

            {isPrivileged && (
                <MeetingSettingsPanel
                    isOpen={settingsOpen}
                    onClose={() => setSettingsOpen(false)}
                    {...meetingSettingsProps}
                />
            )}
        </div>
    )
}

export default VideoMeet
