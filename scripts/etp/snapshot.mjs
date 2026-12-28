#!/usr/bin/env node
/**
 * Record daily European crypto ETP snapshots into data/etp/YYYY-MM-DD.json.
 * The file date is the source NAV date. A failed issuer is skipped and the
 * process still exits 0. Nothing is posted.
 *
 * Usage: node scripts/etp/snapshot.mjs [--dir data/etp] [--issuer 21shares|vaneck|bitwise|coinshares|wisdomtree]
 *        node scripts/etp/snapshot.mjs --backfill-from 2026-11-24
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fetchCoinShares } from "./coinshares.mjs";
import { fetch21Shares, fetchBitwise, fetchVaneck } from "./sources.mjs";
import { fundKey, loadDocs, saveObservations } from "./store.mjs";
import { fetchWisdomTree } from "./wisdomtree.mjs";

const FETCHERS = {
  "21shares": fetch21Shares,
  vaneck: fetchVaneck,
  bitwise: fetchBitwise,
  coinshares: fetchCoinShares,
  wisdomtree: fetchWisdomTree,
};

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index < 0) return null;
  return process.argv[index + 1] || null;
}

async function savedDatesByFund(dir) {
  const docs = await loadDocs(dir);
  const saved = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      const key = fundKey(fund);
      if (!saved.has(key)) saved.set(key, []);
      saved.get(key).push(fund.nav_date);
    }
  }
  return saved;
}

export async function recordSnapshots({ dir, issuers, fetchedAt = new Date().toISOString(), backfillFrom = null }) {
  const savedDates = await savedDatesByFund(dir);
  const observations = [];
  const refreshed = new Set();
  const firstNav = new Map();
  for (const issuer of issuers) {
    try {
      const from = issuer === "bitwise" ? null : backfillFrom;
      if (from) console.log(`ETP ${issuer}: backfill from ${from}.`);
      const result = await FETCHERS[issuer]({ savedDates, from });
      if (!result || result.skipped) continue;
      for (const row of result.observations) {
        observations.push({ ...row, fetched_at: fetchedAt });
        const key = fundKey(row);
        refreshed.add(key);
        if (!firstNav.has(key) && result.firstNav.has(key)) firstNav.set(key, result.firstNav.get(key));
      }
      for (const key of result.refreshed) {
        refreshed.add(key);
        if (result.firstNav.has(key)) firstNav.set(key, result.firstNav.get(key));
      }
    } catch (err) {
      console.log(`ETP source skipped: ${issuer} (${err.message})`);
    }
  }
  const { written } = await saveObservations(dir, { observations, refreshed, firstNav });
  if (!written.length) console.log("ETP snapshot: no file changes.");
  else console.log(`ETP snapshot wrote ${written.join(", ")}`);
  return written;
}

async function main() {
  const dir = path.resolve(argValue("--dir") || process.env.ETP_DIR || path.join(process.cwd(), "data", "etp"));
  const only = argValue("--issuer");
  const backfillFrom = argValue("--backfill-from");
  const issuers = only ? [only] : Object.keys(FETCHERS);
  for (const issuer of issuers) {
    if (!FETCHERS[issuer]) throw new Error(`Unknown issuer ${issuer}.`);
  }
  if (backfillFrom && !/^\d{4}-\d{2}-\d{2}$/.test(backfillFrom)) {
    throw new Error("--backfill-from must be YYYY-MM-DD.");
  }
  await recordSnapshots({ dir, issuers, backfillFrom });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`ETP snapshot failed: ${err.message}`);
    process.exit(1);
  });
}
