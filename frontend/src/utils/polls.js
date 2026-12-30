// Task 20.1 — Poll rules for the form. The server enforces the same ones (backend/src/utils/pollRules.js).
export const MAX_QUESTION_LENGTH = 200;
export const MAX_OPTION_LENGTH = 100;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 10;

export const cleanText = (text) => text.replace(/\s+/g, " ").trim();
// Text made only of spaces or invisible characters counts as blank.
export const isBlank = (text) => !/[\p{L}\p{N}\p{P}\p{S}]/u.test(text);

// Share of voters who chose an option, so a multiple-choice poll can add up to more than 100%.
export const votePercent = (count, voterCount) => (voterCount > 0 ? Math.round((count / voterCount) * 100) : 0);

let nextKey = 0;
export const newOption = (text = "") => {
    nextKey += 1;
    return { key: nextKey, text };
};

export const emptyPollForm = () => ({
    pollId: null,
    question: "",
    options: Array.from({ length: MIN_OPTIONS }, () => newOption()),
    type: "single",
    anonymous: false,
});

export const pollToForm = (poll) => ({
    pollId: poll.id,
    question: poll.question,
    options: poll.options.map((option) => newOption(option.text)),
    type: poll.type,
    anonymous: poll.anonymous,
});

export const formToPayload = ({ pollId, question, options, type, anonymous }) => ({
    pollId,
    poll: { question: cleanText(question), options: options.map((option) => cleanText(option.text)), type, anonymous },
});

// Keys of options that repeat an earlier one, ignoring capitals and extra spaces.
export const duplicateOptionKeys = (options) => {
    const seen = new Set();
    const duplicates = new Set();
    for (const { key, text } of options) {
        if (isBlank(text)) continue;
        const value = cleanText(text).toLowerCase();
        if (seen.has(value)) duplicates.add(key);
        seen.add(value);
    }
    return duplicates;
};

// The first thing still to fix, or null when the poll can be created.
export const pollProblem = ({ question, options }) => {
    if (isBlank(question)) return "Enter a question.";
    if (cleanText(question).length > MAX_QUESTION_LENGTH) {
        return `The question can be at most ${MAX_QUESTION_LENGTH} characters.`;
    }
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
        return `A poll needs ${MIN_OPTIONS} to ${MAX_OPTIONS} options.`;
    }
    if (options.some((option) => isBlank(option.text))) return "Fill in every option.";
    if (options.some((option) => cleanText(option.text).length > MAX_OPTION_LENGTH)) {
        return `Each option can be at most ${MAX_OPTION_LENGTH} characters.`;
    }
    if (duplicateOptionKeys(options).size > 0) return "Each option must be different.";
    return null;
};
