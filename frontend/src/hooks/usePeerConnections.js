import { useMemo, useRef, useState } from "react";
import { createPlaceholderStream } from "../utils/meetingMedia";

const peerConfigConnections = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
    ],
    iceCandidatePoolSize: 10,
};

// Mesh WebRTC: one RTCPeerConnection per remote participant, signalled over the meeting socket.
export default function usePeerConnections({ socketRef, socketIdRef }) {
    const connectionsRef = useRef({});
    const videoRef = useRef([]);
    const [videos, setVideos] = useState([]);

    const api = useMemo(() => {
        const connections = connectionsRef.current;

        const sendSignal = (toId, payload) => {
            socketRef.current?.emit("signal", toId, JSON.stringify(payload));
        };

        const sendOffer = (id) => {
            connections[id].createOffer().then((description) => {
                connections[id].setLocalDescription(description)
                    .then(() => sendSignal(id, { sdp: connections[id].localDescription }))
                    .catch((e) => console.log(e));
            });
        };

        const upsertRemoteVideo = (socketId, stream) => {
            const exists = videoRef.current.find((video) => video.socketId === socketId);
            setVideos((current) => {
                const updated = exists
                    ? current.map((video) => (video.socketId === socketId ? { ...video, stream } : video))
                    : [...current, { socketId, stream, autoplay: true, playsinline: true }];
                videoRef.current = updated;
                return updated;
            });
        };

        return {
            closeAllPeerConnections: () => {
                for (const id of Object.keys(connections)) {
                    try {
                        connections[id]?.close();
                    } catch {
                        // ignore
                    }
                    delete connections[id];
                }
            },

            handleSignal: (fromId, message) => {
                const signal = JSON.parse(message);
                if (fromId === socketIdRef.current) return;

                if (signal.sdp) {
                    connections[fromId].setRemoteDescription(new RTCSessionDescription(signal.sdp)).then(() => {
                        if (signal.sdp.type === "offer") {
                            connections[fromId].createAnswer().then((description) => {
                                connections[fromId].setLocalDescription(description).then(() => {
                                    sendSignal(fromId, { sdp: connections[fromId].localDescription });
                                }).catch((e) => console.log(e));
                            }).catch((e) => console.log(e));
                        }
                    }).catch((e) => console.log(e));
                }

                if (signal.ice) {
                    connections[fromId].addIceCandidate(new RTCIceCandidate(signal.ice)).catch((e) => console.log(e));
                }
            },

            // Creates connections for every client in the room; the newcomer then sends offers to everyone.
            handleUserJoined: (joinedId, clients) => {
                clients.forEach((socketListId) => {
                    const pc = new RTCPeerConnection(peerConfigConnections);
                    connections[socketListId] = pc;

                    pc.onicecandidate = (event) => {
                        if (event.candidate != null) {
                            sendSignal(socketListId, { ice: event.candidate });
                        }
                    };
                    pc.onaddstream = (event) => upsertRemoteVideo(socketListId, event.stream);

                    if (!window.localStream) {
                        window.localStream = createPlaceholderStream();
                    }
                    pc.addStream(window.localStream);
                });

                if (joinedId === socketIdRef.current) {
                    for (const id in connections) {
                        if (id === socketIdRef.current) continue;
                        try {
                            connections[id].addStream(window.localStream);
                        } catch {
                            // ignore
                        }
                        sendOffer(id);
                    }
                }
            },

            // Sends a new local stream to every peer and renegotiates.
            shareStreamWithPeers: (stream) => {
                for (const id in connections) {
                    if (id === socketIdRef.current) continue;
                    connections[id].addStream(stream);
                    sendOffer(id);
                }
            },

            removeRemoteVideo: (socketId) => {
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
