// Tasks 22.1 & 22.2 — Rules for the meeting's one countdown. A timer is { id, endsAt, remainingMs }:
// while it runs `remainingMs` is null, and while it is paused `endsAt` is null.
// Each function takes the current timer and returns { timer } with the new one, {} when nothing has to
// change, or { error } to send back. Callers check who may do this first.
import { randomUUID } from "crypto";

const MAX_TIMER_MINUTES = 180;
const MAX_TIMER_MS = MAX_TIMER_MINUTES * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const TIMER_CHANGED = {
  error: { code: "TIMER_CHANGED", message: "The timer has just changed. Please check it and try again." },
};

const TIMER_FINISHED = { error: { code: "TIMER_FINISHED", message: "The timer has already finished." } };

const isPaused = (timer) => timer.remainingMs !== null;
const isFinished = (timer) => !isPaused(timer) && timer.endsAt <= Date.now();

// A running or paused timer has to be stopped first, so two hosts can't overwrite each other's timer.
export const startTimer = (current, { seconds } = {}) => {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds * 1000 > MAX_TIMER_MS) {
    return {
      error: { code: "INVALID_DURATION", message: `Choose a time from 1 second to ${MAX_TIMER_MINUTES} minutes.` },
    };
  }
  if (current && !isFinished(current)) {
    return { error: { code: "TIMER_RUNNING", message: "A timer is already running. Stop it first." } };
  }
  return {
    timer: { id: randomUUID(), endsAt: Date.now() + seconds * 1000, remainingMs: null },
    details: { seconds },
  };
};

// The rest name the timer they are for, so a late click never changes one that has replaced it.
export const pauseTimer = (current, { timerId } = {}) => {
  if (!current || current.id !== timerId) return TIMER_CHANGED;
  if (isPaused(current)) return {};
  if (isFinished(current)) return TIMER_FINISHED;
  return { timer: { ...current, endsAt: null, remainingMs: current.endsAt - Date.now() } };
};

export const resumeTimer = (current, { timerId } = {}) => {
  if (!current || current.id !== timerId) return TIMER_CHANGED;
  if (!isPaused(current)) return {};
  return { timer: { ...current, endsAt: Date.now() + current.remainingMs, remainingMs: null } };
};

// Works while running or paused.
export const addMinute = (current, { timerId } = {}) => {
  if (!current || current.id !== timerId) return TIMER_CHANGED;
  if (isFinished(current)) return TIMER_FINISHED;
  const remainingMs = (current.remainingMs ?? current.endsAt - Date.now()) + MINUTE_MS;
  if (remainingMs > MAX_TIMER_MS) {
    return { error: { code: "TIMER_TOO_LONG", message: `The timer can be at most ${MAX_TIMER_MINUTES} minutes.` } };
  }
  return {
    timer: isPaused(current) ? { ...current, remainingMs } : { ...current, endsAt: current.endsAt + MINUTE_MS },
  };
};

export const resetTimer = (current, { timerId } = {}) => {
  if (!current) return {};
  if (current.id !== timerId) return TIMER_CHANGED;
  return { timer: null };
};
