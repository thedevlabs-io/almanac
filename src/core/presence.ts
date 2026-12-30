/**
 * The whole definition of a tracked minute.
 *
 * The window has focus, and it is in use: a person did something in it inside
 * the idle window, or a machine did, not too long after a person last had.
 * Nothing else in Almanac may credit time.
 */

/** How often the clock wakes to credit what just passed. */
export const TICK_MS = 15 * 1000;

/**
 * Fifteen minutes, because the gaps it must survive are real work: reading a
 * long file, thinking, waiting on a build. Focus is what keeps that honest.
 * Switching to another app stops the clock at once, whatever this is set to.
 */
export const DEFAULT_IDLE_MINUTES = 15;
export const MIN_IDLE_MINUTES = 1;
export const MAX_IDLE_MINUTES = 60;
export const DEFAULT_IDLE_MS = DEFAULT_IDLE_MINUTES * 60 * 1000;

/**
 * A longer gap than this between ticks means the computer slept. The interval
 * is dropped, not capped: a cap would hand out a tick for every closed lid.
 */
export const SUSPEND_MS = 4 * TICK_MS;

/**
 * How far past the last human signal a machine can carry the clock, in idle
 * windows. Command output shows that work is happening. It does not show that
 * anyone is still in the chair, and `tail -f` would otherwise bank a lunch.
 */
export const MACHINE_GRACE_WINDOWS = 2;

/**
 * How long a new window's `state.active` is not believed.
 *
 * VS Code starts the flag as true and clears it only after two 30 second checks
 * without a key or mouse press and a 10 second debounce (`domActivityTracker.ts`
 * and `userActivityService.ts` in its source). So a window restored at login
 * looks used for up to 100 seconds, and believing it would hold the clock open
 * for a whole idle window with nobody there.
 */
export const ACTIVE_SETTLE_MS = 120 * 1000;

/** How long the clock must have been shut before opening it is a new session. */
export const SESSION_GAP_MS = 5 * 60 * 1000;

/** A viewport that moves this soon after an edit is the edit's own reflow, not reading. */
export const EDIT_SCROLL_MS = 1000;

export const SIGNAL_KINDS = ["editor", "terminal", "debug", "task", "notebook", "tabs", "window"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

/**
 * Whether a signal proves a person, or only that a machine did something.
 *
 * This does not rank surfaces: a keypress in the terminal is as human as one in
 * a file. It separates what software cannot produce by itself from what it can.
 */
export type SignalSource = "human" | "machine";

export interface PresenceState {
  focused: boolean;
  /** Epoch ms of the last signal of either source. Zero means none yet. */
  lastSignal: number;
  /** Epoch ms of the last signal a person must have produced. Zero means none yet. */
  lastHuman: number;
  /** Epoch ms when focus last left. Zero while it never has. */
  unfocusedAt: number;
  lastKind?: SignalKind;
}

/** Opening a window is not working in it, so nothing has happened yet. */
export function initialState(focused: boolean): PresenceState {
  return { focused, lastSignal: 0, lastHuman: 0, unfocusedAt: 0 };
}

export function withFocus(state: PresenceState, focused: boolean, now: number): PresenceState {
  if (focused === state.focused) {
    return state;
  }
  return { ...state, focused, unfocusedAt: focused ? state.unfocusedAt : now };
}

export function withSignal(
  state: PresenceState,
  kind: SignalKind,
  source: SignalSource,
  now: number
): PresenceState {
  return { ...state, lastSignal: now, lastHuman: source === "human" ? now : state.lastHuman, lastKind: kind };
}

export function withinIdle(now: number, last: number, idleMs: number): boolean {
  return last > 0 && now - last < idleMs;
}

/**
 * Whether the window is in use, leaving focus aside.
 *
 * Only `almanac.concurrentProjects` asks this of an unfocused window, and there
 * something must have happened since focus left. Otherwise the keystroke before
 * every alt-tab would carry a repository through an idle window of nothing.
 */
export function isEngaged(state: PresenceState, now: number, idleMs = DEFAULT_IDLE_MS): boolean {
  if (!state.focused && state.lastSignal <= state.unfocusedAt) {
    return false;
  }
  return (
    withinIdle(now, state.lastHuman, idleMs) ||
    (withinIdle(now, state.lastSignal, idleMs) &&
      withinIdle(now, state.lastHuman, idleMs * MACHINE_GRACE_WINDOWS))
  );
}

export function isActive(state: PresenceState, now: number, idleMs = DEFAULT_IDLE_MS): boolean {
  return state.focused && isEngaged(state, now, idleMs);
}

function intervalSeconds(now: number, lastTick: number): number {
  const gap = now - lastTick;
  return gap <= 0 || gap > SUSPEND_MS ? 0 : Math.round(Math.min(gap, TICK_MS) / 1000);
}

/** Seconds the day earns for the interval that ends now. */
export function creditFor(state: PresenceState, now: number, lastTick: number, idleMs = DEFAULT_IDLE_MS): number {
  return isActive(state, now, idleMs) ? intervalSeconds(now, lastTick) : 0;
}

/** Seconds this window's repository earns, focused or not. The day never gets these. */
export function projectCreditFor(
  state: PresenceState,
  now: number,
  lastTick: number,
  idleMs = DEFAULT_IDLE_MS
): number {
  return isEngaged(state, now, idleMs) ? intervalSeconds(now, lastTick) : 0;
}

/**
 * Whether a tick credited now begins a session. Measured from the last credited
 * tick, so an alt-tab to a browser is not one and coming back from lunch is.
 */
export function startsSession(lastCredited: number, now: number): boolean {
  return lastCredited === 0 || now - lastCredited > SESSION_GAP_MS;
}

/** Whether a viewport move was somebody reading. Resizing a pane does not move the top line. */
export function isReading(now: number, lastEdit: number, topLineMoved: boolean): boolean {
  return topLineMoved && now - lastEdit >= EDIT_SCROLL_MS;
}

/** VS Code hands over settings that break their schema as they are, so text or NaN can arrive. */
export function idleWindowMs(minutes: unknown): number {
  return typeof minutes === "number" && Number.isFinite(minutes)
    ? Math.min(Math.max(minutes, MIN_IDLE_MINUTES), MAX_IDLE_MINUTES) * 60 * 1000
    : DEFAULT_IDLE_MS;
}

export interface Explanation {
  state: "counting" | "stopped" | "paused";
  reason: string;
}

const KIND_WORDS: Record<SignalKind, string> = {
  editor: "a file",
  terminal: "the terminal",
  debug: "a debug session",
  task: "a running task",
  notebook: "a notebook",
  tabs: "switching tabs",
  window: "the window",
};

/** Why the clock is or is not running, for the status bar, the sidebar and `almanac.why`. */
export function explain(
  state: PresenceState,
  now: number,
  options: { idleMs?: number; enabled?: boolean; concurrentProjects?: boolean } = {}
): Explanation {
  const { idleMs = DEFAULT_IDLE_MS, enabled = true, concurrentProjects = false } = options;
  if (!enabled) {
    return { state: "paused", reason: "Tracking is paused. Nothing is recorded until you resume it." };
  }
  if (!state.focused) {
    return {
      state: "stopped",
      reason:
        concurrentProjects && isEngaged(state, now, idleMs)
          ? "This window does not have focus, so it adds nothing to your day. Its repository still counts, because almanac.concurrentProjects is on and something has happened here since you left."
          : "This window does not have focus.",
    };
  }
  if (state.lastHuman === 0) {
    return { state: "stopped", reason: "Nothing has happened in this window yet." };
  }

  const what = KIND_WORDS[state.lastKind ?? "window"];
  const quiet = Math.floor((now - state.lastHuman) / 60000);
  const limit = Math.round(idleMs / 60000);
  const grace = limit * MACHINE_GRACE_WINDOWS;
  if (withinIdle(now, state.lastHuman, idleMs)) {
    return { state: "counting", reason: `Last activity: ${what}.` };
  }
  if (!withinIdle(now, state.lastSignal, idleMs)) {
    return { state: "stopped", reason: `No activity for ${quiet} minutes. The clock stops after ${limit}.` };
  }
  if (withinIdle(now, state.lastHuman, idleMs * MACHINE_GRACE_WINDOWS)) {
    return {
      state: "counting",
      reason: `Only ${what} is active. You last did something ${quiet} minutes ago, and this stops at ${grace}.`,
    };
  }
  return {
    state: "stopped",
    reason: `Only ${what} is active, and that stops counting ${grace} minutes after you last did something. It has been ${quiet}.`,
  };
}
