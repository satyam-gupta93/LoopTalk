// Task 21.1 — Reading and writing a meeting's questions. Callers check who may do what first.
import mongoose from "mongoose";
import { Meeting } from "../models/meetingModel.js";
import { MAX_QUESTION_LENGTH, Question } from "../models/questionModel.js";
import { cleanText, isBlank } from "./pollRules.js";

export const QUESTION_LIMIT = { max: 3, windowMs: 60 * 1000 };
export const QUESTION_RATE_LIMITED = {
  ok: false,
  code: "RATE_LIMITED",
  message: "You can ask 3 questions per minute. Please wait a moment.",
};

// Returns { text } with the cleaned question, or { error } with a message for the person asking.
export const validateQuestion = (input) => {
  const text = cleanText(input);
  if (isBlank(text)) return { error: "Enter a question." };
  if (text.length > MAX_QUESTION_LENGTH) {
    return { error: `The question can be at most ${MAX_QUESTION_LENGTH} characters.` };
  }
  return { text };
};

// `participantKey` and `name` must come from the server's own record of who the socket belongs to.
export const askQuestion = async ({ meetingId, participantKey, name, text, anonymous = false }) => {
  // Counted from saved questions, so refreshing the page doesn't reset the limit.
  const recent = await Question.countDocuments({
    meeting: meetingId,
    participantKey,
    createdAt: { $gt: new Date(Date.now() - QUESTION_LIMIT.windowMs) },
  });
  if (recent >= QUESTION_LIMIT.max) return QUESTION_RATE_LIMITED;

  await Question.create({ meeting: meetingId, participantKey, name: anonymous ? null : name, text, anonymous });
  return { ok: true };
};

const QUESTION_CLOSED = { ok: false, code: "QUESTION_CLOSED", message: "This question is no longer open." };

const isQuestionId = (id) => typeof id === "string" && mongoose.isValidObjectId(id);
const openQuestion = (meetingId, questionId) => ({
  _id: questionId,
  meeting: meetingId,
  status: "open",
  archivedAt: null,
});

// This session's questions, newest first, and which one is highlighted.
// Includes identities, so use questionForClient before sending.
export const listQuestions = async (meetingId) => {
  const [questions, meeting] = await Promise.all([
    Question.find({ meeting: meetingId, archivedAt: null }).sort({ createdAt: -1, _id: -1 }).lean(),
    Meeting.findById(meetingId).select("highlightedQuestionId").lean(),
  ]);
  return { questions, highlightedId: String(meeting?.highlightedQuestionId) };
};

// Task 21.2 — `canSeeVoters` is for host and co-hosts only. Everyone else gets just the count and their own vote.
// Task 21.4 — Nobody gets the voters of an anonymous question: the one name missing could be its author.
export const questionForClient = (question, { viewerKey = null, canSeeVoters, highlightedId = null }) => ({
  id: String(question._id),
  text: question.text,
  name: question.anonymous ? null : question.name,
  anonymous: question.anonymous,
  status: question.status,
  isHighlighted: question.status === "open" && String(question._id) === highlightedId,
  askedAt: question.createdAt,
  isMine: question.participantKey === viewerKey,
  voteCount: question.upvotes.length,
  hasVoted: question.upvotes.some((vote) => vote.participantKey === viewerKey),
  ...(canSeeVoters && !question.anonymous && { voters: question.upvotes.map((vote) => vote.name || "Someone") }),
});

// Task 21.2 — Adds or removes one person's upvote. Repeating the same choice changes nothing.
export const setUpvote = async ({ meetingId, questionId, participantKey, name, upvoted }) => {
  if (!isQuestionId(questionId)) return QUESTION_CLOSED;
  const open = openQuestion(meetingId, questionId);
  if (!upvoted) {
    const { matchedCount } = await Question.updateOne(open, { $pull: { upvotes: { participantKey } } });
    return matchedCount > 0 ? { ok: true } : QUESTION_CLOSED;
  }
  // The filter only matches while this person has no vote, so two tabs at once still add just one.
  const { matchedCount } = await Question.updateOne(
    { ...open, "upvotes.participantKey": { $ne: participantKey } },
    { $push: { upvotes: { participantKey, name } } }
  );
  return matchedCount > 0 || (await Question.exists(open)) ? { ok: true } : QUESTION_CLOSED;
};

// Task 21.3 — Marks an open question answered or dismissed, which also takes it off the stage.
export const closeQuestion = async ({ meetingId, questionId, status }) => {
  if (status !== "answered" && status !== "dismissed") {
    return { ok: false, code: "INVALID_REQUEST", message: "Invalid request." };
  }
  if (!isQuestionId(questionId)) return QUESTION_CLOSED;
  const { matchedCount } = await Question.updateOne(openQuestion(meetingId, questionId), { $set: { status } });
  return matchedCount > 0 ? { ok: true } : QUESTION_CLOSED;
};

// Task 21.3 — A meeting has one highlight, so setting it replaces the previous one.
export const setHighlight = async ({ meetingId, questionId, highlighted }) => {
  if (!isQuestionId(questionId)) return QUESTION_CLOSED;
  if (!highlighted) {
    // Only clears this question, so it can't remove one another host has highlighted since.
    await Meeting.updateOne(
      { _id: meetingId, highlightedQuestionId: questionId },
      { $set: { highlightedQuestionId: null } }
    );
    return { ok: true };
  }
  if (!(await Question.exists(openQuestion(meetingId, questionId)))) return QUESTION_CLOSED;
  await Meeting.updateOne({ _id: meetingId }, { $set: { highlightedQuestionId: questionId } });
  return { ok: true };
};

// Task 21.3 — Every question ever asked in the meeting, oldest first, for the host's History.
export const listSavedQuestions = async (meetingId) => {
  const questions = await Question.find({ meeting: meetingId }).sort({ createdAt: 1, _id: 1 }).lean();
  return questions.map((question) => questionForClient(question, { canSeeVoters: true }));
};

// A restarted meeting starts with an empty list. The earlier questions stay saved.
export const archiveQuestions = async (meetingId) => {
  await Question.updateMany({ meeting: meetingId, archivedAt: null }, { $set: { archivedAt: new Date() } });
};
