// Task 10.6 — Ready-to-paste meeting invitation formatter.
// Includes password and passcode link only when set/available.
export const formatMeetingInvite = ({
  title = "LoopTalk Meeting",
  code = "",
  link = "",
  password = null,
  passcodeLink = null,
} = {}) => {
  const safeLink =
    link || (typeof window !== "undefined" && code ? `${window.location.origin}/${code}` : "");
  const lines = [
    `Join ${title || "LoopTalk Meeting"} on LoopTalk`,
    "",
    `Meeting link: ${safeLink}`,
    `Meeting code: ${code}`,
  ];

  if (password) {
    lines.push(`Password: ${password}`);
  }
  if (passcodeLink) {
    lines.push(`Direct link (with passcode): ${passcodeLink}`);
  }

  return lines.join("\n");
};
