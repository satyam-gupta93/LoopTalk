// Task 20.1 — Reading and writing a meeting's polls. Callers check who may do what first.
import mongoose from "mongoose";
import { Poll } from "../models/pollModel.js";
import { validatePoll } from "./pollRules.js";

const MAX_DRAFTS = 50;
const DRAFT_GONE = { ok: false, code: "NOT_FOUND", message: "This draft no longer exists." };

const isPollId = (id) => typeof id === "string" && mongoose.isValidObjectId(id);

const serializePoll = (poll) => ({
  id: String(poll._id),
  question: poll.question,
  options: poll.options.map((option) => ({ id: String(option._id), text: option.text })),
  type: poll.type,
  anonymous: poll.anonymous,
  status: poll.status,
  resultsShared: Boolean(poll.resultsShared),
});

export const listPolls = async (meetingId) => {
  const polls = await Poll.find({ meeting: meetingId }).select("-votes").sort({ createdAt: -1 }).lean();
  return polls.map(serializePoll);
};

// Creates a draft, or updates one when `pollId` is given. Only drafts can be changed.
export const savePollDraft = async ({ meetingId, pollId = null, input, createdBy }) => {
  const { poll, error } = validatePoll(input);
  if (error) return { ok: false, code: "INVALID_POLL", message: error };
  const fields = { ...poll, options: poll.options.map((text) => ({ text })) };

  if (pollId !== null) {
    if (!isPollId(pollId)) return DRAFT_GONE;
    const updated = await Poll.findOneAndUpdate(
      { _id: pollId, meeting: meetingId, status: "draft" },
      { $set: fields },
      { runValidators: true }
    );
    return updated ? { ok: true, pollId } : DRAFT_GONE;
  }

  if ((await Poll.countDocuments({ meeting: meetingId, status: "draft" })) >= MAX_DRAFTS) {
    return { ok: false, code: "TOO_MANY_DRAFTS", message: "Delete a draft before adding another." };
  }
  const created = await Poll.create({ ...fields, meeting: meetingId, createdBy });
  return { ok: true, pollId: String(created._id) };
};

// Task 20.2 — Opens a draft for voting. The unique index on the model refuses a second active poll.
export const launchPollDraft = async ({ meetingId, pollId }) => {
  if (!isPollId(pollId)) return DRAFT_GONE;
  try {
    const poll = await Poll.findOneAndUpdate(
      { _id: pollId, meeting: meetingId, status: "draft" },
      { $set: { status: "active", launchedAt: new Date() } },
      { new: true }
    );
    return poll ? { ok: true, poll: serializePoll(poll) } : DRAFT_GONE;
  } catch (err) {
    if (err?.code !== 11000) throw err;
    return { ok: false, code: "POLL_ACTIVE", message: "Another poll is already active." };
  }
};

// The active poll, or the one with `pollId` if given, plus this person's own vote (null if they haven't
// voted). Never includes other votes.
export const findPollWithOwnVote = async ({ meetingId, participantKey, pollId = null }) => {
  const poll = await Poll.findOne(
    { meeting: meetingId, ...(pollId ? { _id: pollId } : { status: "active" }) },
    { question: 1, options: 1, type: 1, anonymous: 1, status: 1, resultsShared: 1, votes: { $elemMatch: { participantKey } } }
  ).lean();
  if (!poll) return null;
  return { poll: serializePoll(poll), optionIds: poll.votes?.[0]?.optionIds.map(String) ?? null };
};

const POLL_ENDED = { ok: false, code: "POLL_ENDED", message: "This poll has ended." };

// Task 20.2 — Records or replaces one person's vote. `participantKey` must come from the server's own
// record of who the socket belongs to, never from the client.
export const castPollVote = async ({ meetingId, pollId, participantKey, name, optionIds }) => {
  const poll = isPollId(pollId)
    ? await Poll.findOne({ _id: pollId, meeting: meetingId, status: { $ne: "draft" } }).select("-votes").lean()
    : null;
  if (!poll) return { ok: false, code: "NOT_FOUND", message: "This poll is not available." };
  if (poll.status !== "active") return POLL_ENDED;

  const chosen = Array.isArray(optionIds) ? [...new Set(optionIds)] : [];
  if (chosen.length === 0) {
    return { ok: false, code: "INVALID_VOTE", message: "Choose at least one option." };
  }
  if (poll.type === "single" && chosen.length > 1) {
    return { ok: false, code: "INVALID_VOTE", message: "Choose only one option." };
  }
  const validIds = new Set(poll.options.map((option) => String(option._id)));
  if (!chosen.every((id) => typeof id === "string" && validIds.has(id))) {
    return { ok: false, code: "INVALID_VOTE", message: "That option is not part of this poll." };
  }

  const vote = { participantKey, name: poll.anonymous ? null : name, optionIds: chosen, votedAt: new Date() };
  const open = { _id: poll._id, status: "active" };
  const replaceVote = () =>
    Poll.updateOne({ ...open, "votes.participantKey": participantKey }, { $set: { "votes.$": vote } });
  const addVote = () =>
    Poll.updateOne({ ...open, "votes.participantKey": { $ne: participantKey } }, { $push: { votes: vote } });

  // The last replace covers the same person voting from two tabs at once: the slower add finds a vote there.
  for (const write of [replaceVote, addVote, replaceVote]) {
    if ((await write()).matchedCount > 0) return { ok: true, optionIds: chosen };
  }
  return POLL_ENDED;
};

// Votes per option id and, unless the poll is anonymous, the names behind them (otherwise null).
const countVotes = (poll, present = new Map()) => {
  const counts = {};
  const voters = {};
  for (const option of poll.options) {
    const id = String(option._id);
    const chosenBy = poll.votes.filter((vote) => vote.optionIds.some((optionId) => String(optionId) === id));
    counts[id] = chosenBy.length;
    if (!poll.anonymous) {
      voters[id] = chosenBy.map((vote) => present.get(vote.participantKey) || vote.name || "Someone");
    }
  }

  return { counts, voterCount: poll.votes.length, voters: poll.anonymous ? null : voters };
};

// Task 20.3 — Results of a launched poll, live or final.
// `present` maps the participant key of each person in the meeting to their current name.
//   totals: safe for everyone once shared.
//   hostView: totals plus turnout and, unless the poll is anonymous, the names behind each option.
export const getPollResults = async ({ meetingId, pollId, present }) => {
  const poll = await Poll.findOne({ _id: pollId, meeting: meetingId, status: { $ne: "draft" } }).lean();
  if (!poll) return null;

  const { counts, voterCount, voters } = countVotes(poll, present);
  const totals = { pollId: String(poll._id), counts, voterCount };
  return {
    shared: Boolean(poll.resultsShared),
    totals,
    hostView: {
      ...totals,
      presentCount: present.size,
      presentVoterCount: poll.votes.filter((vote) => present.has(vote.participantKey)).length,
      voters,
    },
  };
};

// Results can still be shared after the poll has ended.
export const sharePollResults = async ({ meetingId, pollId }) => {
  const { matchedCount } = isPollId(pollId)
    ? await Poll.updateOne(
        { _id: pollId, meeting: meetingId, status: { $ne: "draft" } },
        { $set: { resultsShared: true } }
      )
    : { matchedCount: 0 };
  return matchedCount > 0
    ? { ok: true }
    : { ok: false, code: "NOT_FOUND", message: "This poll is not available." };
};

// Task 20.4 — Closes voting. Votes only ever match an active poll, so none can be added after this write.
export const endPoll = async ({ meetingId, pollId }) => {
  const poll = isPollId(pollId)
    ? await Poll.findOneAndUpdate(
        { _id: pollId, meeting: meetingId, status: "active" },
        { $set: { status: "ended", endedAt: new Date() } },
        { new: true }
      )
        .select("-votes")
        .lean()
    : null;
  return poll ? { ok: true, poll: serializePoll(poll) } : POLL_ENDED;
};

// Task 20.4 — A meeting that has ended can't have a poll still running.
export const endActivePollForMeeting = async (meetingId, endedAt = new Date()) => {
  await Poll.updateOne({ meeting: meetingId, status: "active" }, { $set: { status: "ended", endedAt } });
};

// Task 20.4 — Finished polls with their results, oldest first, for the host's History.
export const listEndedPolls = async (meetingId) => {
  const polls = await Poll.find({ meeting: meetingId, status: "ended" }).sort({ launchedAt: 1 }).lean();
  return polls.map((poll) => ({
    ...serializePoll(poll),
    launchedAt: poll.launchedAt,
    endedAt: poll.endedAt,
    results: countVotes(poll),
  }));
};

export const deletePollDraft = async ({ meetingId, pollId }) => {
  if (!isPollId(pollId)) return DRAFT_GONE;
  const { deletedCount } = await Poll.deleteOne({ _id: pollId, meeting: meetingId, status: "draft" });
  return deletedCount > 0 ? { ok: true } : DRAFT_GONE;
};
