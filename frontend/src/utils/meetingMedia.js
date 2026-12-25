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

export const playArrivalChime = () => {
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
