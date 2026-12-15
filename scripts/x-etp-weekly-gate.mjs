/**
 * Skip rules for the European ETP weekly X shares.
 * The date key is the Monday of the week. A recorded live post blocks a later
 * live post of that week. A recorded dry-run blocks later dry-runs only.
 * An older week is not backfilled once a newer week is recorded.
 */
import { blockingPosts } from "./x-btc-eth-etf-share-gate.mjs";

export { readPostState, recordShare } from "./x-btc-eth-etf-share-gate.mjs";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function istanbulPart(now, options) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", ...options }).format(now);
}

export function istanbulWeekday(now) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Istanbul", weekday: "short" }).format(now);
  return WEEKDAYS.indexOf(name);
}

export function istanbulHour(now) {
  return Number(istanbulPart(now, { hour: "2-digit", hourCycle: "h23" }));
}

export function istanbulMinute(now) {
  return Number(istanbulPart(now, { minute: "2-digit" }));
}

/** Saturday window from startHour through 23:30 Europe/Istanbul. */
export function etpWindowOpen(now, { weekday = 6, startHour = 16 } = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return false;
  if (istanbulWeekday(now) !== weekday) return false;
  const hour = istanbulHour(now);
  const minute = istanbulMinute(now);
  if (hour < startHour || hour > 23) return false;
  if (hour === 23 && minute > 30) return false;
  return true;
}

function skip(reason, weekStart, message) {
  return {
    proceed: false,
    skipped: true,
    reason,
    date: weekStart || null,
    message,
  };
}

export function decideEtpWeeklyShare({ weekStart, dryRun, posts, now, window, block = null }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(weekStart || "")) ? String(weekStart) : null;
  if (block?.reason) return skip(block.reason, date, block.message);
  if (!etpWindowOpen(now, window)) {
    return skip("outside_window", date, window?.label || "European ETP weekly is outside its posting window.");
  }
  if (!date) return skip("incomplete", null, "European ETP week is not ready to share.");
  const blocking = blockingPosts(posts, dryRun);
  const newest = blocking.map((post) => post.date).sort().at(-1) || null;
  if (blocking.some((post) => post.date === date)) {
    return skip("already_posted", date, `ETP week ${date} was already shared.`);
  }
  if (newest && date < newest) {
    return skip("no_backfill", date, `Not backfilling ETP week ${date} after ${newest}.`);
  }
  return {
    proceed: true,
    skipped: false,
    reason: null,
    date,
    message: `Sharing ETP week ${date}.`,
  };
}
