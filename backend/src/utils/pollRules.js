// Task 20.1 — What makes a poll valid. The client mirrors these rules in frontend/src/utils/polls.js.
export const POLL_TYPES = ["single", "multiple"];
export const MAX_QUESTION_LENGTH = 200;
export const MAX_OPTION_LENGTH = 100;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 10;

export const cleanText = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
// Text made only of spaces or invisible characters counts as blank.
export const isBlank = (text) => !/[\p{L}\p{N}\p{P}\p{S}]/u.test(text);

// Returns { poll } with cleaned values, or { error } with a message for the host.
export const validatePoll = (input) => {
  const question = cleanText(input?.question);
  if (isBlank(question)) return { error: "Enter a question." };
  if (question.length > MAX_QUESTION_LENGTH) {
    return { error: `The question can be at most ${MAX_QUESTION_LENGTH} characters.` };
  }

  const rawOptions = Array.isArray(input?.options) ? input.options : [];
  if (rawOptions.length < MIN_OPTIONS || rawOptions.length > MAX_OPTIONS) {
    return { error: `A poll needs ${MIN_OPTIONS} to ${MAX_OPTIONS} options.` };
  }
  const options = rawOptions.map(cleanText);
  if (options.some(isBlank)) return { error: "Fill in every option." };
  if (options.some((text) => text.length > MAX_OPTION_LENGTH)) {
    return { error: `Each option can be at most ${MAX_OPTION_LENGTH} characters.` };
  }
  if (new Set(options.map((text) => text.toLowerCase())).size !== options.length) {
    return { error: "Each option must be different." };
  }

  if (!POLL_TYPES.includes(input.type) || typeof input.anonymous !== "boolean") {
    return { error: "Invalid poll settings." };
  }
  return { poll: { question, options, type: input.type, anonymous: input.anonymous } };
};
