import { areaOf } from "./whiteboardDraw.js";
import { goToArea, sharedView, sideOf } from "./whiteboardView.js";

const VIEW_DELAY_MS = 60;
const RETRY_DELAY_MS = 1000;
const ACK_TIMEOUT_MS = 8000;
// How long someone who drew out of sight is pointed to after their last change.
const ACTIVITY_MS = 6000;

// The host or co-host who opened the whiteboard first is the presenter: the others' boards show what is on theirs, until
// someone moves around or draws on their own. It also remembers who is drawing where, for the arrow at the edge.
// `getView` and `showView` read and change this person's view, and `notify` tells the board that something changed.
export default function createFollowing({ getSocket, getView, showView, notify }) {
    let presenter = null; // { socketId, view: { x, y, zoom, width, height } or null }
    let following = true; // what this person wants; there may be nobody to follow
    let isOpen = false;
    let size = null; // of the board on this screen
    let presenting = false; // whether this is a host or co-host with the board open
    let announceTimer = null;
    let viewTimer = null;
    const activity = new Map(); // { area, at, timer } by socket id
    let status = { key: "", value: { presenterId: null, following: false, hint: null } };

    const isConnected = () => Boolean(getSocket()?.connected);
    const presenterId = () => (presenter && presenter.socketId !== getSocket()?.id ? presenter.socketId : null);
    const isFollowing = () => Boolean(isOpen && following && presenterId());
    const showPresenterView = () => {
        if (isFollowing() && presenter.view && size) showView(sharedView(presenter.view, size));
    };

    const ownView = () => {
        const view = getView();
        return view && size ? { ...view, ...size } : null;
    };
    const announce = () => {
        clearTimeout(announceTimer);
        if (!isConnected()) return; // `rejoined` does it again
        const open = presenting;
        getSocket().timeout(ACK_TIMEOUT_MS).emit("set-whiteboard-open", { open, view: ownView() }, (timedOut, res) => {
            if (open !== presenting || !(timedOut || res?.code === "RATE_LIMITED")) return;
            clearTimeout(announceTimer);
            announceTimer = setTimeout(announce, RETRY_DELAY_MS);
        });
    };
    const sendView = () => {
        viewTimer = null;
        const view = ownView();
        if (presenting && view && isConnected()) getSocket().emit("whiteboard-view", view);
    };

    const forget = (socketId) => {
        clearTimeout(activity.get(socketId)?.timer);
        activity.delete(socketId);
    };
    // The last person who drew out of sight.
    const findHint = () => {
        const view = getView();
        if (!isOpen || !view || !size || isFollowing()) return null;
        return [...activity]
            .map(([socketId, { area, at }]) => ({ socketId, area, at, side: sideOf(view, size, area) }))
            .filter(({ side }) => side)
            .reduce((last, hint) => (last && last.at >= hint.at ? last : hint), null);
    };

    return {
        // The same object until something changes.
        getStatus: () => {
            const hint = findHint();
            const value = {
                presenterId: presenterId(),
                following: isFollowing(),
                hint: hint && { socketId: hint.socketId, side: hint.side },
            };
            const key = JSON.stringify(value);
            if (key !== status.key) status = { key, value };
            return status.value;
        },
        // Opening the board always starts with following.
        open: () => {
            isOpen = true;
            following = true;
            showPresenterView();
            notify();
        },
        close: () => {
            isOpen = false;
            size = null;
        },
        setSize: (next) => {
            size = next;
            showPresenterView();
            notify();
        },
        stop: () => {
            if (!following) return;
            following = false;
            notify();
        },
        start: () => {
            following = true;
            showPresenterView();
            notify();
        },
        setPresenting: (next) => {
            if (presenting === next) return;
            presenting = next;
            announce();
        },
        rejoined: () => {
            if (presenting) announce();
        },
        // Call this whenever the view or the size changes.
        viewChanged: () => {
            if (presenting) viewTimer ??= setTimeout(sendView, VIEW_DELAY_MS);
        },
        receivePresenter: (next) => {
            presenter = next || null;
            showPresenterView();
            notify();
        },
        receiveView: ({ socketId, view } = {}) => {
            if (!view || presenter?.socketId !== socketId) return;
            presenter = { ...presenter, view };
            showPresenterView();
        },
        noteDrawing: (socketId, strokes) => {
            const area = socketId && areaOf(strokes);
            if (!area) return;
            forget(socketId);
            const timer = setTimeout(() => {
                forget(socketId);
                notify();
            }, ACTIVITY_MS);
            activity.set(socketId, { area, at: performance.now(), timer });
        },
        forget,
        forgetAll: () => [...activity.keys()].forEach(forget),
        goToHint: () => {
            const hint = findHint();
            if (hint) showView(goToArea(getView(), size, hint.area));
        },
    };
}
