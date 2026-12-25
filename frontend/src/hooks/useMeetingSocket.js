import { useMemo, useRef } from "react";
import io from "socket.io-client";

// Owns the meeting socket. Listeners are registered once per connection and always dispatch to the
// handlers bound on the latest render, so they never read stale component state.
export default function useMeetingSocket(serverUrl) {
    const socketRef = useRef(null);
    const socketIdRef = useRef(null);
    const handlersRef = useRef({});

    const api = useMemo(() => ({
        bindHandlers: (handlers) => {
            handlersRef.current = handlers;
        },

        connectSocket: () => {
            const socket = io.connect(serverUrl, {
                secure: false,
                reconnection: true,
                reconnectionDelay: 1000,
                reconnectionDelayMax: 3000,
            });
            socketRef.current = socket;

            socket.on("connect", () => {
                socketIdRef.current = socket.id;
            });
            for (const event of Object.keys(handlersRef.current)) {
                socket.on(event, (...args) => handlersRef.current[event]?.(...args));
            }
            return socket;
        },

        disconnectSocket: ({ leaveCall = false } = {}) => {
            try {
                if (leaveCall) socketRef.current?.emit("leave-call");
                socketRef.current?.disconnect();
            } catch {
                // ignore
            }
        },
    }), [serverUrl]);

    return { socketRef, socketIdRef, ...api };
}
