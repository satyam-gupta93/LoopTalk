import axios from "axios";
import server from "../../environment";

// Task 5.4 — Fetch public meeting preview & pre-join status checks.
export const fetchMeetingPreview = async (code) => {
  try {
    const response = await axios.get(
      `${server}/api/meetings/${encodeURIComponent(code)}/preview`,
      { withCredentials: true }
    );
    return {
      ok: true,
      status: response.status,
      preview: response.data?.preview || null,
    };
  } catch (err) {
    if (!err?.response) {
      return {
        ok: false,
        status: 0,
        code: "OFFLINE",
        message: "You appear to be offline. Please try again.",
        preview: null,
      };
    }
    return {
      ok: false,
      status: err.response.status,
      code: err.response.data?.code || "ERROR",
      message:
        err.response.data?.message || "Something went wrong. Please try again shortly.",
      preview: err.response.data?.preview || null,
    };
  }
};
