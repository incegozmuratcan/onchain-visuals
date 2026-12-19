/**
 * Latest-period-only skip rules for the new share cards.
 * A recorded live post blocks later live posts of that period.
 * A recorded dry-run blocks later dry-runs only.
 * A period older than or equal to the newest recorded period is not posted.
 */
import { blockingPosts, readPostState, recordShare } from "./x-btc-eth-etf-share-gate.mjs";

export { readPostState, recordShare };

export function decideLatestPeriodShare({ assessment, expectedStart, dryRun, posts, label = "period" }) {
  const start = String(assessment?.start || expectedStart || "");
  if (!start || (expectedStart && start !== expectedStart)) {
    return {
      proceed: false,
      skipped: true,
      reason: "incomplete",
      noNewSession: false,
      date: expectedStart || start || null,
      message: `${label} gate checked ${start || "no period"}; the share period starts ${expectedStart}.`,
    };
  }
  if (!assessment?.complete) {
    return {
      proceed: false,
      skipped: true,
      reason: "incomplete",
      noNewSession: false,
      date: start,
      message: assessment?.message || `${label} ${start} is not complete yet.`,
    };
  }
  const blocking = blockingPosts(posts, dryRun);
  const newest = blocking.map((post) => post.date).sort().at(-1) || null;
  const recorded = blocking.some((post) => post.date === start);
  if (recorded || (newest && start <= newest)) {
    return {
      proceed: false,
      skipped: true,
      reason: recorded ? "already_posted" : "no_new_session",
      noNewSession: true,
      date: start,
      message: recorded
        ? `${label} ${start} was already shared. No new period to post.`
        : `No new ${label} after ${newest}. Not posting ${start}.`,
    };
  }
  return {
    proceed: true,
    skipped: false,
    reason: null,
    noNewSession: false,
    date: start,
    message: `Sharing ${label} ${start}.`,
  };
}
