import crypto from "crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

const randomSegment = (length) => {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  }
  return out;
};

// Easy-to-read LoopTalk meeting code, e.g. "abc-defg-hij".
export const MEETING_CODE_REGEX = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

export const generateMeetingCode = () =>
  `${randomSegment(3)}-${randomSegment(4)}-${randomSegment(3)}`;
