import { useEffect, useRef, useState } from "react";

const SAMPLE_INTERVAL_MS = 150;
const SPEAKING_THRESHOLD = 0.025;
const RING_HANGOVER_MS = 500;
const ACTIVE_SPEAKER_HOLD_MS = 1500;

const computeRms = (analyser, buffer) => {
    analyser.getByteTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i += 1) {
        const normalized = (buffer[i] - 128) / 128;
        sum += normalized * normalized;
    }
    return Math.sqrt(sum / buffer.length);
};

// Task 17.2 — Measures remote audio levels on a 150ms timer using Web Audio AnalyserNode.
// Returns `speakingIds` (for the highlighted tile ring) and `activeSpeakerId` (loudest for >= 1.5s).
export default function useActiveSpeaker({ videos, participantMediaStatus }) {
    const [activeSpeakerId, setActiveSpeakerId] = useState(null);
    const [speakingIds, setSpeakingIds] = useState(() => new Set());

    const statusRef = useRef(participantMediaStatus);
    statusRef.current = participantMediaStatus;

    const audioCtxRef = useRef(null);
    const nodesRef = useRef(new Map()); // key -> { socketId, streamId, source, analyser, buffer }
    const lastSpokeAtRef = useRef(new Map()); // socketId -> timestamp
    const candidateRef = useRef({ socketId: null, since: 0 });
    const activeSpeakerRef = useRef(null);

    // Sync Web Audio analyser nodes with remote camera streams.
    useEffect(() => {
        const AudioCtx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
        if (!AudioCtx) return;

        const nodes = nodesRef.current;
        const desiredKeys = new Set();

        for (const video of videos) {
            if (!video?.stream || !video.socketId) continue;
            const status = statusRef.current[video.socketId];
            const isScreenShare = Boolean(
                status?.screenSharing && status?.screenStreamId && video.streamId === status.screenStreamId
            );
            if (isScreenShare) continue;

            const hasAudio = video.stream.getAudioTracks?.().some((t) => t.readyState === "live");
            if (!hasAudio) continue;

            const key = video.key || `${video.socketId}:${video.streamId}`;
            desiredKeys.add(key);

            if (!nodes.has(key)) {
                try {
                    if (!audioCtxRef.current) {
                        audioCtxRef.current = new AudioCtx();
                    }
                    const ctx = audioCtxRef.current;
                    if (ctx.state === "suspended") {
                        ctx.resume().catch(() => {});
                    }
                    const source = ctx.createMediaStreamSource(video.stream);
                    const analyser = ctx.createAnalyser();
                    analyser.fftSize = 256;
                    analyser.smoothingTimeConstant = 0.5;
                    source.connect(analyser);
                    nodes.set(key, {
                        socketId: video.socketId,
                        streamId: video.streamId,
                        source,
                        analyser,
                        buffer: new Uint8Array(analyser.fftSize),
                    });
                } catch {
                    // ignore streams that cannot be connected to AudioContext
                }
            }
        }

        for (const [key, entry] of nodes.entries()) {
            if (!desiredKeys.has(key)) {
                try {
                    entry.source.disconnect();
                    entry.analyser.disconnect();
                } catch {
                    // ignore
                }
                nodes.delete(key);
            }
        }
    }, [videos]);

    // Timer-based level sampling (no requestAnimationFrame) so detection never slows the call.
    useEffect(() => {
        const timer = setInterval(() => {
            const now = Date.now();
            const nodes = nodesRef.current;
            const statuses = statusRef.current || {};
            const levels = new Map(); // socketId -> max rms

            for (const entry of nodes.values()) {
                const status = statuses[entry.socketId];
                // Muted participants never become active speaker or show speaking ring.
                if (status && status.micOn === false) continue;

                const rms = computeRms(entry.analyser, entry.buffer);
                const prev = levels.get(entry.socketId) || 0;
                if (rms > prev) levels.set(entry.socketId, rms);
            }

            let loudestId = null;
            let loudestRms = SPEAKING_THRESHOLD;
            const nextSpeaking = new Set();

            for (const [socketId, rms] of levels.entries()) {
                if (rms >= SPEAKING_THRESHOLD) {
                    lastSpokeAtRef.current.set(socketId, now);
                    nextSpeaking.add(socketId);
                    if (rms > loudestRms) {
                        loudestRms = rms;
                        loudestId = socketId;
                    }
                }
            }

            // Apply short hangover so the ring doesn't flicker between words.
            for (const [socketId, ts] of lastSpokeAtRef.current.entries()) {
                const status = statuses[socketId];
                if ((status && status.micOn === false) || now - ts > RING_HANGOVER_MS) {
                    lastSpokeAtRef.current.delete(socketId);
                } else if (levels.has(socketId)) {
                    nextSpeaking.add(socketId);
                }
            }

            // Update speakingIds state only when membership actually changes.
            setSpeakingIds((prev) => {
                if (prev.size === nextSpeaking.size && [...prev].every((id) => nextSpeaking.has(id))) {
                    return prev;
                }
                return nextSpeaking;
            });

            // Clear activeSpeaker if they muted or left.
            const curActive = activeSpeakerRef.current;
            if (curActive && (!levels.has(curActive) || statuses[curActive]?.micOn === false)) {
                activeSpeakerRef.current = null;
                setActiveSpeakerId(null);
            }

            // Active speaker must remain loudest for at least 1.5s (ignores coughs/clicks).
            if (loudestId) {
                if (candidateRef.current.socketId === loudestId) {
                    if (now - candidateRef.current.since >= ACTIVE_SPEAKER_HOLD_MS && activeSpeakerRef.current !== loudestId) {
                        activeSpeakerRef.current = loudestId;
                        setActiveSpeakerId(loudestId);
                    }
                } else {
                    candidateRef.current = { socketId: loudestId, since: now };
                }
            } else {
                candidateRef.current = { socketId: null, since: 0 };
            }
        }, SAMPLE_INTERVAL_MS);

        return () => clearInterval(timer);
    }, []);

    // Close AudioContext on unmount.
    useEffect(() => {
        const nodes = nodesRef.current;
        return () => {
            for (const entry of nodes.values()) {
                try {
                    entry.source.disconnect();
                    entry.analyser.disconnect();
                } catch {
                    // ignore
                }
            }
            nodes.clear();
            if (audioCtxRef.current) {
                audioCtxRef.current.close().catch(() => {});
                audioCtxRef.current = null;
            }
        };
    }, []);

    return { activeSpeakerId, speakingIds };
}
