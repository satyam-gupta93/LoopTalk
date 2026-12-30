import { useState } from "react";
import { cleanText, isBlank } from "../utils/polls";

const ACK_TIMEOUT_MS = 8000;
const OFFLINE_MESSAGE = "You're offline. Try again once you're reconnected.";
const FAILED_MESSAGE = "Something went wrong. Please try again.";

// Task 21.1 — The meeting's questions and the one being written.
// The text lives here rather than in the panel, so opening chat doesn't lose a half-written question.
// Task 21.2 — Also upvotes and the chosen order.
// Task 21.3 — Also closing and highlighting, for host and co-hosts.
// Task 21.4 — The Anonymous choice stays on after asking, so a second question never shows a name by surprise.
export default function useQuestions({ socketRef, canAsk, canManage }) {
    const [questions, setQuestions] = useState([]);
    const [sortBy, setSortBy] = useState("votes");
    const [text, setText] = useState("");
    const [anonymous, setAnonymous] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [pendingId, setPendingId] = useState(null);
    const [listError, setListError] = useState("");

    const canSubmit = canAsk && !busy && !isBlank(text);

    // The server sends newest first and sorting keeps that order for equal votes, so everyone sees the same list.
    const openQuestions = questions.filter((question) => question.status === "open");
    if (sortBy === "votes") openQuestions.sort((a, b) => b.voteCount - a.voteCount);

    const ask = () => {
        if (!canSubmit) return;
        if (!socketRef.current?.connected) {
            setError(OFFLINE_MESSAGE);
            return;
        }
        setBusy(true);
        setError("");
        const question = { text: cleanText(text), anonymous };
        socketRef.current.timeout(ACK_TIMEOUT_MS).emit("ask-question", question, (timedOut, res) => {
            setBusy(false);
            if (timedOut || !res?.ok) {
                setError(res?.message || FAILED_MESSAGE);
                return;
            }
            setText("");
        });
    };

    // Sends one change to an existing question. `onDone` runs once the server has accepted it.
    const changeQuestion = (event, id, change, { onDone, showError = setListError } = {}) => {
        if (pendingId) return;
        if (!socketRef.current?.connected) {
            showError(OFFLINE_MESSAGE);
            return;
        }
        setPendingId(id);
        setListError("");
        socketRef.current.timeout(ACK_TIMEOUT_MS).emit(event, { questionId: id, ...change }, (timedOut, res) => {
            setPendingId(null);
            if (timedOut || !res?.ok) showError(res?.message || FAILED_MESSAGE);
            else onDone?.();
        });
    };

    const toggleUpvote = ({ id, hasVoted }) => {
        const upvoted = !hasVoted;
        // Show it straight away. The server's list follows and has the final count.
        const showVote = () =>
            setQuestions((prev) =>
                prev.map((question) =>
                    question.id === id && question.hasVoted !== upvoted
                        ? { ...question, hasVoted: upvoted, voteCount: question.voteCount + (upvoted ? 1 : -1) }
                        : question
                )
            );
        changeQuestion("upvote-question", id, { upvoted }, { onDone: showVote });
    };

    const setHighlighted = (id, highlighted, showError) =>
        changeQuestion("highlight-question", id, { highlighted }, { showError });

    return {
        setQuestions,
        highlightedQuestion: openQuestions.find((question) => question.isHighlighted) || null,
        setHighlighted,
        questionsPanelProps: {
            questions: openQuestions,
            closedQuestions: questions.filter((question) => question.status !== "open"),
            sortBy,
            onChangeSort: setSortBy,
            canManage,
            pendingId,
            listError,
            onToggleUpvote: toggleUpvote,
            onToggleHighlight: ({ id, isHighlighted }) => setHighlighted(id, !isHighlighted),
            onCloseQuestion: ({ id }, status) => changeQuestion("close-question", id, { status }),
            text,
            anonymous,
            canAsk,
            canSubmit,
            busy,
            error,
            onChangeText: (value) => {
                setText(value);
                setError("");
            },
            onToggleAnonymous: () => setAnonymous((prev) => !prev),
            onAsk: ask,
        },
    };
}
