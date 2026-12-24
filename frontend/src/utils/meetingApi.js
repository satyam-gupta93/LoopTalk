import axios from "axios";
import server from "../../environment";

// Task 6.1 — Guest passes are kept per meeting for this browser tab session.
const guestPassKey = (code) => `looptalk_guest_pass_${code}`;

export const getStoredGuestPass = (code) => {
  try {
    const stored = JSON.parse(sessionStorage.getItem(guestPassKey(code)) || "null");
    if (!stored?.token || new Date(stored.expiresAt).getTime() <= Date.now()) {
      sessionStorage.removeItem(guestPassKey(code));
      return null;
    }
    return stored;
  } catch {
    return null;
  }
};

export const clearStoredGuestPass = (code) => {
  sessionStorage.removeItem(guestPassKey(code));
};

export const requestGuestPass = async (code, displayName) => {
  try {
    const response = await axios.post(
      `${server}/api/meetings/${encodeURIComponent(code)}/guest-pass`,
      { displayName }
    );
    const pass = {
      token: response.data.guestPass,
      displayName: response.data.displayName,
      expiresAt: response.data.expiresAt,
    };
    sessionStorage.setItem(guestPassKey(code), JSON.stringify(pass));
    return { ok: true, pass };
  } catch (err) {
    if (!err?.response) {
      return { ok: false, message: "You appear to be offline. Please try again." };
    }
    return {
      ok: false,
      code: err.response.data?.code || "ERROR",
      fieldError: err.response.data?.errors?.displayName || "",
      message: err.response.data?.message || "Something went wrong. Please try again shortly.",
    };
  }
};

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
