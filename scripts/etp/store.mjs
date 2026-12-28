/**
 * Merge daily ETP snapshots. A later run fills gaps and never replaces a
 * finite value with an empty one. Rewriting the same values is a no-op.
 */
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const NUMERIC = ["nav_per_share", "units_outstanding", "aum", "flow"];
const TEXT = ["name", "isin", "currency", "units_date"];

export function fundKey(fund) {
  return `${fund.issuer}\t${fund.ticker}`;
}

export function emptyDoc(navDate) {
  return { nav_date: navDate, funds: [] };
}

function finiteOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function canonicalize(fund) {
  const row = {
    issuer: fund.issuer,
    ticker: fund.ticker,
    name: fund.name || null,
    isin: fund.isin || null,
    currency: fund.currency || null,
    nav_per_share: finiteOrNull(fund.nav_per_share),
    units_outstanding: finiteOrNull(fund.units_outstanding),
    aum: finiteOrNull(fund.aum),
    nav_date: fund.nav_date,
    units_date: fund.units_date || null,
    fetched_at: fund.fetched_at,
    flags: [...(fund.flags || [])].sort(),
  };
  const flow = finiteOrNull(fund.flow);
  if (flow != null) row.flow = flow;
  if (fund.asset) row.asset = fund.asset;
  return row;
}

export function mergeFund(prev, next) {
  if (!prev) return canonicalize({ ...next, flags: next.flags || [] });
  const out = canonicalize(prev);
  let changed = false;
  for (const key of NUMERIC) {
    const value = finiteOrNull(next[key]);
    if (value == null) continue;
    if (out[key] !== value) changed = true;
    out[key] = value;
  }
  for (const key of TEXT) {
    if (typeof next[key] !== "string" || !next[key]) continue;
    if (out[key] !== next[key]) changed = true;
    out[key] = next[key];
  }
  if (typeof next.asset === "string" && next.asset && out.asset !== next.asset) {
    changed = true;
    out.asset = next.asset;
  }
  if (next.nav_date && out.nav_date !== next.nav_date) {
    changed = true;
    out.nav_date = next.nav_date;
  }
  if (changed) out.fetched_at = next.fetched_at;
  return out;
}

export function flagsFor(point, prev, firstNavDate) {
  const flags = [];
  const units = finiteOrNull(point.units_outstanding);
  const prevUnits = prev ? finiteOrNull(prev.units_outstanding) : null;
  if (units === 0 && (prevUnits == null || prevUnits > 0)) flags.push("units_to_zero");
  const nav = finiteOrNull(point.nav_per_share);
  if (prevUnits != null && units != null && nav != null) {
    const flow = (units - prevUnits) * nav;
    const aum = finiteOrNull(point.aum);
    const base = aum != null && aum > 0 ? aum : units > 0 && nav > 0 ? units * nav : null;
    if (base != null && Math.abs(flow) > 0.2 * base) flags.push("flow_over_20pct_aum");
  }
  if (point.nav_date && point.units_date && point.nav_date !== point.units_date) flags.push("date_mismatch");
  if (firstNavDate && point.nav_date === firstNavDate) flags.push("new_fund");
  return flags.sort();
}

function sortFunds(doc) {
  doc.funds.sort((a, b) => (a.issuer === b.issuer ? a.ticker.localeCompare(b.ticker) : a.issuer.localeCompare(b.issuer)));
}

/**
 * docs is a Map of nav_date -> document. observations are successful fetches
 * only. refreshed keys are issuer+ticker pairs fetched this run. firstNav maps
 * those keys to the source's earliest NAV date (fund inception in the source).
 * Funds that were not refreshed are left untouched, including their flags.
 */
export function applyObservations({ docs, observations, refreshed, firstNav }) {
  for (const obs of observations) {
    if (!obs?.nav_date || !obs.issuer || !obs.ticker) continue;
    const doc = docs.get(obs.nav_date) || emptyDoc(obs.nav_date);
    const idx = doc.funds.findIndex((fund) => fund.issuer === obs.issuer && fund.ticker === obs.ticker);
    const merged = mergeFund(idx >= 0 ? doc.funds[idx] : null, obs);
    if (idx >= 0) doc.funds[idx] = merged;
    else doc.funds.push(merged);
    docs.set(obs.nav_date, doc);
  }

  const byKey = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds) {
      const key = fundKey(fund);
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(fund);
    }
  }
  for (const [key, funds] of byKey) {
    if (!refreshed.has(key)) continue;
    funds.sort((a, b) => (a.nav_date < b.nav_date ? -1 : a.nav_date > b.nav_date ? 1 : 0));
    const first = firstNav.get(key) || null;
    let prev = null;
    for (const fund of funds) {
      fund.flags = flagsFor(fund, prev, first);
      prev = fund;
    }
  }
  for (const doc of docs.values()) sortFunds(doc);
  return docs;
}

export function docJson(doc) {
  const body = {
    nav_date: doc.nav_date,
    funds: doc.funds.map((fund) => canonicalize(fund)),
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}

export async function loadDocs(dir) {
  const docs = new Map();
  let names = [];
  try {
    names = await readdir(dir);
  } catch (err) {
    if (err.code === "ENOENT") return docs;
    throw err;
  }
  for (const name of names) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(name)) continue;
    const raw = await readFile(path.join(dir, name), "utf8");
    const doc = JSON.parse(raw);
    if (!doc?.nav_date || !Array.isArray(doc.funds)) continue;
    docs.set(doc.nav_date, doc);
  }
  return docs;
}

export async function writeChangedDocs(dir, before, after) {
  await mkdir(dir, { recursive: true });
  const written = [];
  for (const [navDate, doc] of after) {
    if (!doc.funds.length) continue;
    const next = docJson(doc);
    const prevDoc = before.get(navDate);
    const prev = prevDoc ? docJson(prevDoc) : null;
    if (prev === next) continue;
    await writeFile(path.join(dir, `${navDate}.json`), next);
    written.push(navDate);
  }
  written.sort();
  return written;
}

function cloneDocs(docs) {
  const copy = new Map();
  for (const [navDate, doc] of docs) copy.set(navDate, JSON.parse(JSON.stringify(doc)));
  return copy;
}

export async function saveObservations(dir, { observations, refreshed, firstNav }) {
  const before = await loadDocs(dir);
  const docs = cloneDocs(before);
  applyObservations({ docs, observations, refreshed, firstNav });
  const written = await writeChangedDocs(dir, before, docs);
  return { written, docs };
}
