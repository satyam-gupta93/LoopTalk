import { useEffect, useState } from "react";
import { formToPayload, pollProblem } from "../utils/polls";

const ACK_TIMEOUT_MS = 8000;

// Task 20.1 — The meeting's polls (host and co-hosts only) and the poll being written.
// The form lives here rather than in the panel, so opening chat doesn't lose a half-written poll.
// Task 20.2 — Also this person's own vote. The active poll itself arrives with the live room state.
// Task 20.3 — And its results: always for host and co-hosts, for everyone else once shared.
export default function usePolls({ socketRef, activePoll, canManage, panelOpen }) {
    const [polls, setPolls] = useState([]);
    const [pollForm, setPollForm] = useState(null);
    const [pollFormOpen, setPollFormOpen] = useState(false);
    const [pollBusy, setPollBusy] = useState(false);
    const [pollError, setPollError] = useState("");
    const [ownVote, setOwnVote] = useState(null); // { pollId, optionIds }
    const [pollResults, setPollResults] = useState(null);
    const [seenPollStage, setSeenPollStage] = useState(null);

    // Task 20.4 — `activePoll` stays after it ends (status "ended") until the next poll is launched.
    const activePollId = activePoll?.id ?? null;
    const isVotingOpen = activePoll?.status === "active";
    const visibleForm = canManage && pollFormOpen ? pollForm : null;
    // A vote for an earlier poll doesn't count for this one.
    const votedOptionIds = (activePollId && ownVote?.pollId === activePollId && ownVote.optionIds) || null;
    const needsVote = isVotingOpen && !votedOptionIds;
    const hasFinalResults = Boolean(activePollId) && !isVotingOpen && activePoll.resultsShared;

    // Checked here too, so a co-host who loses the role stops seeing results that weren't shared.
    const canSeeResults = canManage || Boolean(activePoll?.resultsShared);
    const visibleResults = canSeeResults && pollResults?.pollId === activePollId ? pollResults : null;

    // Seeing the poll in the panel is as good as dismissing its notice. Final results are a new stage of the
    // same poll, so they get a notice of their own.
    const pollStage = activePollId && `${activePollId}:${hasFinalResults ? "results" : "vote"}`;
    const pollVisible = panelOpen && !visibleForm;
    useEffect(() => {
        if (pollVisible && pollStage) setSeenPollStage(pollStage);
    }, [pollVisible, pollStage]);

    const send = (event, payload, onSuccess) => {
        if (pollBusy) return;
        if (!socketRef.current?.connected) {
            setPollError("You're offline. Try again once you're reconnected.");
            return;
        }
        setPollBusy(true);
        setPollError("");
        socketRef.current.timeout(ACK_TIMEOUT_MS).emit(event, payload, (timedOut, res) => {
            setPollBusy(false);
            if (timedOut || !res?.ok) {
                setPollError(res?.message || "Something went wrong. Please try again.");
                return;
            }
            onSuccess?.();
        });
    };

    // Passing null discards the form and returns to the list.
    const changePollForm = (form) => {
        setPollForm(form);
        setPollFormOpen(Boolean(form));
        setPollError("");
    };
    // Shows the list with the active poll, keeping any half-written poll for later.
    const showPollList = () => {
        setPollFormOpen(false);
        setPollError("");
    };

    return {
        setPolls,
        setOwnVote,
        setPollResults,
        needsVote,
        hasFinalResults,
        showPollAlert: (needsVote || hasFinalResults) && !pollVisible && seenPollStage !== pollStage,
        dismissPollAlert: () => setSeenPollStage(pollStage),
        showPollList,
        pollsPanelProps: {
            canManage,
            polls,
            activePoll,
            votedOptionIds,
            results: visibleResults,
            form: visibleForm,
            hasUnfinishedForm: Boolean(pollForm),
            busy: pollBusy,
            error: pollError,
            onChangeForm: changePollForm,
            onResumeForm: () => changePollForm(pollForm),
            onSave: () => {
                if (!pollForm || pollProblem(pollForm)) return;
                send("save-poll", formToPayload(pollForm), () => changePollForm(null));
            },
            onDelete: (poll) => {
                if (window.confirm(`Delete the draft "${poll.question}"?`)) send("delete-poll", { pollId: poll.id });
            },
            onLaunch: (poll) => send("launch-poll", { pollId: poll.id }),
            onShareResults: () => send("share-poll-results", { pollId: activePollId }),
            onEnd: () => {
                if (window.confirm("End this poll? Nobody will be able to vote or change their vote.")) {
                    send("end-poll", { pollId: activePollId });
                }
            },
            onVote: (optionIds, onSuccess) => send("cast-vote", { pollId: activePollId, optionIds }, onSuccess),
        },
    };
}
