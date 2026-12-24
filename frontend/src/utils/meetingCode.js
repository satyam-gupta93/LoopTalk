// Easy-to-read LoopTalk meeting code, e.g. "abc-defg-hij".
export const MEETING_CODE_REGEX = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

export const isValidMeetingCode = (code) =>
  typeof code === "string" && MEETING_CODE_REGEX.test(code.trim().toLowerCase());

/**
 * Extracts and normalizes a LoopTalk meeting code from:
 * - a raw code ("abc-defg-hij", "  ABC-DEFG-HIJ  ")
 * - a full or partial meeting link ("https://looptalk.app/abc-defg-hij?utm_source=x#top")
 * - pasted invite text containing a link ("Join me: http://localhost:5173/abc-defg-hij?ref=1")
 *
 * Returns the lowercase "abc-defg-hij" code, or null if malformed.
 */
export const extractMeetingCode = (rawInput) => {
  if (typeof rawInput !== "string") return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const direct = trimmed.toLowerCase();
  if (MEETING_CODE_REGEX.test(direct)) {
    return direct;
  }

  // If the user pasted a full URL (or text containing a URL), parse it first.
  const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
  if (urlMatch) {
    try {
      const parsed = new URL(urlMatch[0]);
      const segments = parsed.pathname.split("/").filter(Boolean);
      const lastSegment = segments[segments.length - 1]?.toLowerCase() || "";
      if (MEETING_CODE_REGEX.test(lastSegment)) {
        return lastSegment;
      }
    } catch {
      // Fall through to path-based extraction.
    }
  }

  // Handle schemeless links or paths like "localhost:5173/abc-defg-hij?utm=1" or "/abc-defg-hij/".
  const withoutQueryOrHash = trimmed.split(/[?#]/)[0];
  const segments = withoutQueryOrHash.split("/").filter(Boolean);
  const lastSegment = segments[segments.length - 1]?.trim().toLowerCase() || "";
  if (MEETING_CODE_REGEX.test(lastSegment)) {
    return lastSegment;
  }

  return null;
};
