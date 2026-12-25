import { useMemo, useRef, useState } from "react";
import { applyScreenSenderBitrate, createPlaceholderStream, preferHighQualityScreenCodec } from "../utils/meetingMedia";

const peerConfigConnections = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
    ],
    iceCandidatePoolSize: 10,
};

// Mesh WebRTC: one RTCPeerConnection per remote participant, signalled over the meeting socket.
// Camera/mic senders and screen-share senders are tracked separately so sharing never replaces the camera (Task 16.2).
export default function usePeerConnections({ socketRef, socketIdRef }) {
    const connectionsRef = useRef({});
    const cameraSendersRef = useRef({});
    const screenSendersRef = useRef({});
    const screenStreamRef = useRef(null);
    const videoRef = useRef([]);
    const [videos, setVideos] = useState([]);

    const api = useMemo(() => {
        const connections = connectionsRef.current;
        const cameraSenders = cameraSendersRef.current;
        const screenSenders = screenSendersRef.current;

        const sendSignal = (toId, payload) => {
            socketRef.current?.emit("signal", toId, JSON.stringify(payload));
        };

        const sendOffer = (id) => {
            const pc = connections[id];
            if (!pc) return;
            pc.createOffer().then((description) => {
                pc.setLocalDescription(description)
                    .then(() => sendSignal(id, { sdp: pc.localDescription }))
                    .catch((e) => console.log(e));
            }).catch((e) => console.log(e));
        };

        const removeStreamEntry = (socketId, streamId) => {
            setVideos((current) => {
                const updated = current.filter(
                    (video) => !(video.socketId === socketId && video.streamId === streamId)
                );
                videoRef.current = updated;
                return updated;
            });
        };

        const upsertRemoteStream = (socketId, stream) => {
            if (!stream) return;
            const streamId = stream.id;
            const key = `${socketId}:${streamId}`;

            stream.onremovetrack = () => {
                if (stream.getTracks().length === 0) {
                    removeStreamEntry(socketId, streamId);
                }
            };

            setVideos((current) => {
                const exists = current.some((video) => video.key === key);
                const updated = exists
                    ? current.map((video) => (video.key === key ? { ...video, stream } : video))
                    : [...current, { key, socketId, streamId, stream, autoplay: true, playsinline: true }];
                videoRef.current = updated;
                return updated;
            });
        };

        const attachStreamTracks = (pc, stream) => {
            if (!stream) return [];
            return stream.getTracks().map((track) => pc.addTrack(track, stream));
        };

        const detachSenders = (pc, senders) => {
            if (!pc || !Array.isArray(senders)) return;
            senders.forEach((sender) => {
                try {
                    pc.removeTrack(sender);
                } catch {
                    // ignore if peer already closed or sender already removed
                }
            });
        };

        return {
            // keepScreen preserves our own screen stream so new peers created after a reconnect still receive it.
            closeAllPeerConnections: ({ keepScreen = false } = {}) => {
                for (const id of Object.keys(connections)) {
                    try {
                        connections[id]?.close();
                    } catch {
                        // ignore
                    }
                    delete connections[id];
                    delete cameraSenders[id];
                    delete screenSenders[id];
                }
                if (!keepScreen) screenStreamRef.current = null;
            },

            removeRemoteStream: (socketId, streamId) => {
                if (!socketId || !streamId) return;
                removeStreamEntry(socketId, streamId);
            },

            handleSignal: (fromId, message) => {
                const signal = JSON.parse(message);
                if (fromId === socketIdRef.current) return;
                const pc = connections[fromId];
                if (!pc) return;

                if (signal.sdp) {
                    pc.setRemoteDescription(new RTCSessionDescription(signal.sdp)).then(() => {
                        if (signal.sdp.type === "offer") {
                            pc.createAnswer().then((description) => {
                                pc.setLocalDescription(description).then(() => {
                                    sendSignal(fromId, { sdp: pc.localDescription });
                                    // Task 16.8 — An answer cannot add more m-lines than the offer had.
                                    // If we have screen-share tracks that were not in the newcomer's offer, send a follow-up offer.
                                    const peerScreenSenders = screenSenders[fromId];
                                    if (peerScreenSenders?.length) {
                                        const hasUnnegotiatedScreen = pc
                                            .getTransceivers()
                                            .some((t) => peerScreenSenders.includes(t.sender) && t.currentDirection === null);
                                        if (hasUnnegotiatedScreen) {
                                            sendOffer(fromId);
                                        }
                                    }
                                }).catch((e) => console.log(e));
                            }).catch((e) => console.log(e));
                        }
                    }).catch((e) => console.log(e));
                }

                if (signal.ice) {
                    pc.addIceCandidate(new RTCIceCandidate(signal.ice)).catch((e) => console.log(e));
                }
            },

            // Creates connections for every client in the room; the newcomer then sends offers to everyone.
            handleUserJoined: (joinedId, clients) => {
                clients.forEach((socketListId) => {
                    if (socketListId === socketIdRef.current) return;
                    if (connections[socketListId]) return;

                    const pc = new RTCPeerConnection(peerConfigConnections);
                    connections[socketListId] = pc;

                    pc.onicecandidate = (event) => {
                        if (event.candidate != null) {
                            sendSignal(socketListId, { ice: event.candidate });
                        }
                    };
                    pc.ontrack = (event) => {
                        const stream = event.streams?.[0];
                        if (stream) {
                            upsertRemoteStream(socketListId, stream);
                        }
                    };

                    if (!window.localStream) {
                        window.localStream = createPlaceholderStream();
                    }
                    cameraSenders[socketListId] = attachStreamTracks(pc, window.localStream);

                    // If we are already sharing our screen, send it to the newcomer too.
                    if (screenStreamRef.current) {
                        screenSenders[socketListId] = attachStreamTracks(pc, screenStreamRef.current);
                        preferHighQualityScreenCodec(pc, screenSenders[socketListId]);
                    }
                });

                // Task 16.9 — Re-apply per-peer screen bitrate caps whenever peer count changes.
                if (screenStreamRef.current) {
                    const peerCount = Object.keys(connections).length;
                    for (const id of Object.keys(screenSenders)) {
                        applyScreenSenderBitrate(screenSenders[id], peerCount);
                    }
                }

                if (joinedId === socketIdRef.current) {
                    for (const id in connections) {
                        if (id === socketIdRef.current) continue;
                        sendOffer(id);
                    }
                }
            },

            // Replaces only the camera/mic tracks on every peer and renegotiates (leaves screen share untouched).
            shareStreamWithPeers: (stream) => {
                for (const id in connections) {
                    if (id === socketIdRef.current) continue;
                    const pc = connections[id];
                    detachSenders(pc, cameraSenders[id]);
                    cameraSenders[id] = attachStreamTracks(pc, stream);
                    sendOffer(id);
                }
            },

            // Task 16.2 / 16.9 — Add screen-share tracks alongside the camera on every peer, cap bitrate, and renegotiate.
            addScreenStream: (stream) => {
                screenStreamRef.current = stream;
                const peerCount = Object.keys(connections).length;
                for (const id in connections) {
                    if (id === socketIdRef.current) continue;
                    const pc = connections[id];
                    detachSenders(pc, screenSenders[id]);
                    screenSenders[id] = attachStreamTracks(pc, stream);
                    preferHighQualityScreenCodec(pc, screenSenders[id]);
                    applyScreenSenderBitrate(screenSenders[id], peerCount);
                    sendOffer(id);
                }
            },

            // Task 16.2 — Remove only the screen-share tracks and renegotiate; camera stays untouched.
            removeScreenStream: () => {
                screenStreamRef.current = null;
                for (const id in connections) {
                    if (id === socketIdRef.current) continue;
                    const pc = connections[id];
                    if (!screenSenders[id]?.length) continue;
                    detachSenders(pc, screenSenders[id]);
                    delete screenSenders[id];
                    sendOffer(id);
                }
            },

            removeRemoteVideo: (socketId) => {
                if (connections[socketId]) {
                    try {
                        connections[socketId].close();
                    } catch {
                        // ignore
                    }
                    delete connections[socketId];
                    delete cameraSenders[socketId];
                    delete screenSenders[socketId];
                }
                setVideos((current) => {
                    const updated = current.filter((video) => video.socketId !== socketId);
                    videoRef.current = updated;
                    return updated;
                });
            },

            resetRemoteVideos: () => {
                setVideos([]);
                videoRef.current = [];
            },
        };
    }, [socketRef, socketIdRef]);

    return { videos, ...api };
}
