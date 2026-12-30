const DEVICE_STORAGE_KEY = "looptalk.mediaDevices";

export const loadSavedDevices = () => {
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

export const saveDeviceChoices = (next) => {
    try {
        localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // ignore storage errors
    }
};

// Task 11.8 — Map getUserMedia errors to a user-facing problem type.
export const classifyMediaError = (err) => {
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

export const isInsecureMediaContext = () =>
    (typeof window !== "undefined" && window.isSecureContext === false) ||
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia;

export const isSpeakerSelectionSupported = () =>
    typeof HTMLMediaElement !== "undefined" &&
    typeof HTMLMediaElement.prototype.setSinkId === "function";

// Task 16.1 — Screen sharing requires getDisplayMedia (unsupported on most mobile browsers).
export const isScreenShareSupported = () =>
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getDisplayMedia === "function";

// Task 16.4 — Detect when the presenter picked the current LoopTalk browser tab.
export const isSharingCurrentTab = (stream) => {
    const track = stream?.getVideoTracks?.()[0];
    if (!track) return false;
    const surface = track.getSettings?.()?.displaySurface;
    if (surface !== "browser") return false;
    const label = String(track.label || "").toLowerCase();
    const title = typeof document !== "undefined" ? String(document.title || "").trim().toLowerCase() : "";
    const host = typeof window !== "undefined" ? String(window.location.host || "").trim().toLowerCase() : "";
    return Boolean((title && label.includes(title)) || (host && label.includes(host)));
};

// Task 16.1 — Distinguish cancelling the browser picker from blocked screen-share permission.
export const classifyDisplayMediaError = (err) => {
    const name = err?.name || "";
    const msg = String(err?.message || "");
    if (name === "AbortError") return "cancelled";
    if (name === "SecurityError") return "denied";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        if (/system|policy|disallowed|blocked/i.test(msg)) return "denied";
        if (msg === "Permission denied" || /user|cancel/i.test(msg)) return "cancelled";
        return "denied";
    }
    return "other";
};

// Task 16.9 — Tune screen-share contentHint and frame rate:
// Keep "detail" so text and UI stay sharp; allow 30 fps for browser tabs with audio and 15 fps for static screens/docs.
export const applyScreenShareQuality = (stream) => {
    const videoTrack = stream?.getVideoTracks?.()[0];
    if (!videoTrack) return;
    const settings = videoTrack.getSettings?.() || {};
    const isVideoTab = settings.displaySurface === "browser" && (stream.getAudioTracks?.().length || 0) > 0;
    const maxFps = isVideoTab ? 30 : 15;

    try {
        if ("contentHint" in videoTrack) {
            videoTrack.contentHint = "detail";
        }
    } catch {
        // ignore unsupported contentHint
    }

    if (typeof videoTrack.applyConstraints === "function") {
        videoTrack.applyConstraints({ frameRate: { ideal: maxFps, max: maxFps } }).catch(() => {});
    }
};

// Task 16.9 — Prefer VP9 then H.264 over VP8 on the screen-share video transceiver for sharper text & video.
export const preferHighQualityScreenCodec = (pc, senders) => {
    if (!pc || !Array.isArray(senders) || typeof RTCRtpSender?.getCapabilities !== "function") return;
    const videoSender = senders.find((s) => s?.track?.kind === "video");
    if (!videoSender) return;
    const transceiver = pc.getTransceivers?.().find((t) => t.sender === videoSender);
    if (!transceiver || typeof transceiver.setCodecPreferences !== "function") return;

    try {
        const capabilities = RTCRtpSender.getCapabilities("video");
        const codecs = capabilities?.codecs || [];
        if (codecs.length === 0) return;

        const rank = (mime) => {
            const m = String(mime || "").toLowerCase();
            if (m === "video/vp9") return 0;
            if (m === "video/h264") return 1;
            return 2;
        };
        const sorted = [...codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType));
        transceiver.setCodecPreferences(sorted);
    } catch {
        // ignore if browser rejects codec preference reordering
    }
};

// Task 16.9 — Keep full resolution (scaleResolutionDownBy: 1, maintain-resolution) and only cap bitrate in 4+ peer mesh calls.
export const applyScreenSenderBitrate = (senders, peerCount = 1) => {
    if (!Array.isArray(senders) || senders.length === 0) return;

    senders.forEach((sender) => {
        if (!sender || sender.track?.kind !== "video" || typeof sender.getParameters !== "function") return;
        const maxBitrate = peerCount >= 6 ? 1_800_000 : peerCount >= 4 ? 2_500_000 : undefined;

        try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
                params.encodings = [{}];
            }
            const nextEncoding = { ...params.encodings[0], scaleResolutionDownBy: 1 };
            if (maxBitrate) {
                nextEncoding.maxBitrate = maxBitrate;
            } else {
                delete nextEncoding.maxBitrate;
            }
            params.encodings[0] = nextEncoding;
            params.degradationPreference = "maintain-resolution";
            sender.setParameters(params).catch(() => {});
        } catch {
            // ignore if sender is closed or browser rejects parameter update
        }
    });
};

// A remembered device that was unplugged falls back to the default device (`fellBack: true`).
const requestDeviceStream = async (kind, deviceId) => {
    if (deviceId) {
        try {
            return {
                stream: await navigator.mediaDevices.getUserMedia({
                    [kind]: { deviceId: { exact: deviceId } },
                }),
                fellBack: false,
            };
        } catch (err) {
            if (err?.name !== "OverconstrainedError" && err?.name !== "NotFoundError") {
                throw err;
            }
            const stream = await navigator.mediaDevices.getUserMedia({ [kind]: true });
            return { stream, fellBack: true };
        }
    }
    return {
        stream: await navigator.mediaDevices.getUserMedia({ [kind]: true }),
        fellBack: false,
    };
};

export const requestVideoStream = (deviceId) => requestDeviceStream("video", deviceId);
export const requestAudioStream = (deviceId) => requestDeviceStream("audio", deviceId);

const createSilentTrack = () => {
    const ctx = new AudioContext();
    const oscillator = ctx.createOscillator();
    const dst = oscillator.connect(ctx.createMediaStreamDestination());
    oscillator.start();
    ctx.resume();
    return Object.assign(dst.stream.getAudioTracks()[0], { enabled: false });
};

const createBlackTrack = ({ width = 640, height = 480 } = {}) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    canvas.getContext("2d").fillRect(0, 0, width, height);
    const stream = canvas.captureStream();
    return Object.assign(stream.getVideoTracks()[0], { enabled: false });
};

// Silent/black stream so peer connections still work in listen-only mode.
export const createPlaceholderStream = () => new MediaStream([createBlackTrack(), createSilentTrack()]);

const playTones = (tones) => {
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
        tones.forEach(([freq, delay, duration]) => playTone(freq, now + delay, duration));
        setTimeout(() => ctx.close().catch(() => {}), 500);
    } catch {
        // Ignore if browser blocks autoplay audio before user interaction.
    }
};

export const playArrivalChime = () => playTones([[660, 0, 0.14], [880, 0.12, 0.2]]);

// Task 18.2 — Softer, lower chime so hosts can tell a raised hand from a waiting-room arrival.
export const playHandChime = () => playTones([[523, 0, 0.12], [523, 0.15, 0.22]]);

// Task 22.2 — Three rising notes when the meeting timer runs out.
export const playTimerEndSound = () => playTones([[659, 0, 0.18], [784, 0.22, 0.18], [1047, 0.44, 0.45]]);
