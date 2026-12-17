/**
 * Skip rules for the combined BTC+ETH ETF daily X share.
 * A dash, blank, or missing issuer cell is incomplete. Explicit 0 is filled.
 * parseFarsideEtfTable fills a '-' or blank from data/farside-overrides.json
 * before this gate. A number Farside printed is never replaced.
 * A recorded live post blocks every later run of that date. A recorded dry-run
 * blocks later dry-runs only, so a same-day live post can still go out.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sessions that must never be posted. Daily post state is the Actions
 * artifact `btc-eth-etf-daily`, restored into artifacts/ on each run, not a
 * file in the repo. The weekly job calls this same selector: a skipped date
 * is not a due daily, so it does not hold the weekly card.
 */
export const DAILY_SKIP_DATES = ["2026-12-03", "2026-12-04"];

function dailySkipSet(skipDates) {
  const source = skipDates === undefined ? DAILY_SKIP_DATES : skipDates;
  const list = Array.isArray(source) ? source : [];
  return new Set(list.map((date) => String(date)).filter((date) => DATE.test(date)));
}

function tickerList(tickers) {
  const list = Array.isArray(tickers) ? tickers : [];
  if (!list.length) return "";
  const shown = list.slice(0, 12).join(", ");
  return list.length > 12 ? `${shown}, and ${list.length - 12} more` : shown;
}

function assetProblem(label, fill) {
  if (!fill?.date) return `${label} has no session row`;
  if (fill.complete) return null;
  const why = [];
  if (fill.missingTickers?.length) why.push(`missing ${tickerList(fill.missingTickers)}`);
  if (!fill.totalReady) why.push("total is not a number");
  if (!why.length) why.push("row is incomplete");
  return `${label} ${fill.date} ${why.join("; ")}`;
}

export function blockingPosts(posts, dryRun) {
  return (Array.isArray(posts) ? posts : []).filter((post) => {
    if (!post || !DATE.test(String(post.date || ""))) return false;
    if (post.mode === "live") return true;
    return Boolean(dryRun) && post.mode === "dry-run";
  });
}

/**
 * One daily post: the latest NYSE session that is newer than the latest
 * posted date and fully ready on both BTC and ETH. When several ready
 * sessions are pending, only that latest one is posted. Every older pending
 * session in the pool is returned in `skippedDates` so the caller can record
 * it and never post it later. An unready session newer than the chosen day
 * stays unposted so the next run can retry it. With no posted history, only
 * the latest started session is eligible, so a first run does not walk back
 * through the archive. `today` is the America/New_York date. Dates in
 * DAILY_SKIP_DATES, and dates passed in `recordedSkips`, are left unposted.
 * Pass `skipDates` to replace DAILY_SKIP_DATES; an empty array posts every
 * ready session that is not in `recordedSkips`.
 */
export function selectDailyEtfSession({
  btcSessions,
  ethSessions,
  dryRun,
  posts,
  today,
  isTradingDay,
  skipDates,
  recordedSkips,
}) {
  const tradingDay = typeof isTradingDay === "function" ? isTradingDay : () => true;
  const skip = dailySkipSet(skipDates);
  for (const date of Array.isArray(recordedSkips) ? recordedSkips : []) {
    const text = String(date || "");
    if (DATE.test(text)) skip.add(text);
  }
  const btcByDate = sessionByDate(btcSessions);
  const ethByDate = sessionByDate(ethSessions);
  const dates = [...new Set([...btcByDate.keys(), ...ethByDate.keys()])]
    .filter((date) => (!today || date <= today) && tradingDay(date) && !skip.has(date))
    .sort();
  const rows = dates.map((date) => ({
    date,
    btc: btcByDate.get(date) || null,
    eth: ethByDate.get(date) || null,
  }));
  const ready = (row) => Boolean(row.btc?.complete && row.eth?.complete);
  const blocking = blockingPosts(posts, dryRun);
  const newest = blocking.map((post) => post.date).sort().at(-1) || null;
  const pool = newest ? rows.filter((row) => row.date > newest) : rows.slice(-1);

  const readyRows = pool.filter(ready);
  const target = readyRows.length ? readyRows[readyRows.length - 1] : null;
  if (!target) {
    if (!pool.length) {
      return {
        proceed: false,
        skipped: true,
        reason: newest ? "no_new_session" : "incomplete",
        noNewSession: Boolean(newest),
        date: newest,
        skippedDates: [],
        message: newest
          ? `No new Farside session after ${newest}. Not posting an older session.`
          : "Farside has no ETF session to share.",
      };
    }
    const pending = pool[0];
    const parts = [assetProblem("BTC", pending.btc), assetProblem("ETH", pending.eth)].filter(Boolean);
    return {
      proceed: false,
      skipped: true,
      reason: "incomplete",
      noNewSession: false,
      date: pending.date,
      skippedDates: [],
      message: `Farside session ${pending.date} is not ready to share. ${parts.join(". ")}.`,
    };
  }
  if (newest && target.date <= newest) {
    return {
      proceed: false,
      skipped: true,
      reason: "no_new_session",
      noNewSession: true,
      date: target.date,
      skippedDates: [],
      message: `No new Farside session after ${newest}. Not posting ${target.date}.`,
    };
  }
  const skippedDates = pool.filter((row) => row.date < target.date).map((row) => row.date);
  const skippedText = skippedDates.length ? ` Skipping ${skippedDates.join(", ")}.` : "";
  return {
    proceed: true,
    skipped: false,
    reason: null,
    noNewSession: false,
    date: target.date,
    skippedDates,
    message: `Sharing ETF session ${target.date}.${skippedText}`,
  };
}

function sessionByDate(sessions) {
  const map = new Map();
  for (const row of Array.isArray(sessions) ? sessions : []) {
    if (row && DATE.test(String(row.date || ""))) map.set(String(row.date), row);
  }
  return map;
}

export function decideEtfShare({ btc, eth, dryRun, posts }) {
  const sessionDate = [btc?.date, eth?.date].filter(Boolean).sort().at(-1) || null;
  const sameSession = Boolean(btc?.date && eth?.date && btc.date === eth.date);
  const ready = Boolean(sameSession && btc.complete && eth.complete);
  if (!ready) {
    const parts = [assetProblem("BTC", btc), assetProblem("ETH", eth)].filter(Boolean);
    if (btc?.date && eth?.date && btc.date !== eth.date) {
      parts.push(`BTC ${btc.date} and ETH ${eth.date} are different sessions`);
    }
    return {
      proceed: false,
      skipped: true,
      reason: "incomplete",
      noNewSession: false,
      date: sessionDate,
      message: `Farside latest session is not ready to share. ${parts.join(". ")}.`,
    };
  }
  const blocking = blockingPosts(posts, dryRun);
  const newest = blocking.map((post) => post.date).sort().at(-1) || null;
  const recorded = blocking.some((post) => post.date === btc.date);
  if (recorded || (newest && btc.date <= newest)) {
    const reason = recorded ? "already_posted" : "no_new_session";
    const message = recorded
      ? `ETF date ${btc.date} was already shared. No new Farside session to post.`
      : `No new Farside session after ${newest}. Not posting ${btc.date}.`;
    return {
      proceed: false,
      skipped: true,
      reason,
      noNewSession: true,
      date: btc.date,
      message,
    };
  }
  return {
    proceed: true,
    skipped: false,
    reason: null,
    noNewSession: false,
    date: btc.date,
    message: `Sharing ETF session ${btc.date}.`,
  };
}

async function readPostStateDocument(file) {
  let raw = "";
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return {};
    throw error;
  }
  if (!raw.trim()) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return parsed;
}

export async function readPostState(file) {
  const doc = await readPostStateDocument(file);
  return Array.isArray(doc.posts) ? doc.posts : [];
}

export async function readSkippedDates(file) {
  const doc = await readPostStateDocument(file);
  const list = Array.isArray(doc.skipped) ? doc.skipped : [];
  return [...new Set(list.map((date) => String(date || "")).filter((date) => DATE.test(date)))].sort();
}

export async function recordSkippedDates(file, dates) {
  const incoming = (Array.isArray(dates) ? dates : [])
    .map((date) => String(date || ""))
    .filter((date) => DATE.test(date));
  const doc = await readPostStateDocument(file);
  const skipped = new Set(
    (Array.isArray(doc.skipped) ? doc.skipped : []).map((date) => String(date || "")).filter((date) => DATE.test(date)),
  );
  if (!incoming.length) return [...skipped].sort();
  for (const date of incoming) skipped.add(date);
  const list = [...skipped].sort();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ ...doc, skipped: list }, null, 2)}\n`);
  return list;
}

export async function recordShare(file, entry) {
  if (!DATE.test(String(entry?.date || ""))) {
    throw new Error("Share state date must be YYYY-MM-DD.");
  }
  if (entry.mode !== "live" && entry.mode !== "dry-run") {
    throw new Error("Share state mode must be live or dry-run.");
  }
  const doc = await readPostStateDocument(file);
  const posts = (Array.isArray(doc.posts) ? doc.posts : []).filter(
    (post) => !(post?.date === entry.date && post?.mode === entry.mode),
  );
  const saved = {
    date: entry.date,
    mode: entry.mode,
    at: entry.at || new Date().toISOString(),
    postId: entry.postId ?? null,
    postUrl: entry.postUrl ?? null,
  };
  if (entry.source) saved.source = entry.source;
  posts.push(saved);
  posts.sort(
    (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.at).localeCompare(String(b.at)),
  );
  const trimmed = posts.slice(-80);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ ...doc, posts: trimmed }, null, 2)}\n`);
  return trimmed;
}
