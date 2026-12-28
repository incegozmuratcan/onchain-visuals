#!/usr/bin/env node
/**
 * Daily ETP flow from saved snapshots.
 * flow = (units_t − units_{t−1}) × NAV_t
 * VanEck prints units rounded to 1,000, so a |flow| below 1,000×NAV is 0.
 * Non-USD flows convert to USD with that date's ECB rate from Frankfurter.
 * Prints a Monday–Friday summary per issuer, in USD. Does not post anywhere.
 *
 * Usage: node scripts/etp/flows.mjs [--dir data/etp] [--week YYYY-MM-DD] [--funds]
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadDocs } from "./store.mjs";

const FRANKFURTER = "https://api.frankfurter.app";

export function utcDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatIso(date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso, days) {
  const date = utcDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return formatIso(date);
}

export function mondayOf(iso) {
  const date = utcDate(iso);
  const weekday = date.getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  date.setUTCDate(date.getUTCDate() + delta);
  return formatIso(date);
}

export function weekdays(monday) {
  return [0, 1, 2, 3, 4].map((offset) => addDays(monday, offset));
}

export function dailyFlow(prev, current) {
  if (current && typeof current.flow === "number" && Number.isFinite(current.flow)) return current.flow;
  if (!prev) return null;
  const prevUnits = prev.units_outstanding;
  const units = current.units_outstanding;
  const nav = current.nav_per_share;
  if (![prevUnits, units, nav].every((value) => typeof value === "number" && Number.isFinite(value))) return null;
  let flow = (units - prevUnits) * nav;
  if (current.issuer === "vaneck" && Math.abs(flow) < 1000 * Math.abs(nav)) flow = 0;
  return flow;
}

function seriesFromDocs(docs) {
  const byKey = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      const key = `${fund.issuer}\t${fund.ticker}\t${fund.currency || ""}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(fund);
    }
  }
  for (const funds of byKey.values()) {
    funds.sort((a, b) => (a.nav_date < b.nav_date ? -1 : a.nav_date > b.nav_date ? 1 : 0));
  }
  return byKey;
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function previousBaseline(funds, index) {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const fund = funds[cursor];
    if (finite(fund.units_outstanding) && finite(fund.nav_per_share)) return fund;
  }
  return null;
}

/**
 * Tuesday–Friday use the previous units print inside the same Monday–Friday.
 * Monday is (Monday units − prior Friday units) × Monday NAV, and only when
 * that prior Friday snapshot exists for this ETP. Otherwise Monday has no flow.
 */
export function weekdayFlowBaseline(funds, index, monday) {
  const current = funds[index];
  if (!current) return null;
  if (typeof current.flow === "number" && Number.isFinite(current.flow)) return current;
  if (current.nav_date === monday) {
    const friday = addDays(monday, -3);
    const prev = funds.find((fund) => fund.nav_date === friday);
    if (!prev || !finite(prev.units_outstanding) || !finite(prev.nav_per_share)) return null;
    return prev;
  }
  const prev = previousBaseline(funds, index);
  if (!prev) return null;
  const weekFriday = addDays(monday, 4);
  if (prev.nav_date < monday || prev.nav_date > weekFriday) return null;
  return prev;
}

export function summarizeWeek(docs, monday, { usdRate = (currency) => (currency === "USD" || !currency ? 1 : null) } = {}) {
  const days = weekdays(monday);
  const friday = addDays(monday, 4);
  const daySet = new Set(days);
  const present = new Set([...docs.keys()].filter((date) => daySet.has(date)));
  const series = seriesFromDocs(docs);
  const totals = new Map();
  const daily = new Map();
  const fundFlows = [];
  const warnings = [];

  for (const funds of series.values()) {
    const sample = funds[0];
    const seen = new Set(funds.map((fund) => fund.nav_date));
    const inView = funds.some((fund) => fund.nav_date >= addDays(monday, -7) && fund.nav_date <= friday);
    if (inView) {
      for (const day of days) {
        if (!seen.has(day)) warnings.push(`${sample.issuer} ${sample.ticker} ${day}: missing NAV`);
      }
    }
    for (const day of days) {
      const index = funds.findIndex((fund) => fund.nav_date === day);
      if (index < 0) continue;
      const current = funds[index];
      const label = `${current.issuer} ${current.ticker} ${day}`;
      if (!finite(current.nav_per_share)) warnings.push(`${label}: missing NAV`);
      if (!finite(current.units_outstanding)) warnings.push(`${label}: missing units`);
      const prev = weekdayFlowBaseline(funds, index, monday);
      if (!prev) warnings.push(`${label}: missing prior-day baseline`);
      const flow = dailyFlow(prev, current);
      if (flow == null) continue;
      const currency = current.currency || "USD";
      const rate = currency === "USD" ? 1 : usdRate(currency, day);
      if (!finite(rate)) {
        warnings.push(`${label}: missing USD rate for ${currency}`);
        continue;
      }
      const flowUsd = flow * rate;
      totals.set(current.issuer, (totals.get(current.issuer) || 0) + flowUsd);
      const dayKey = `${day}\t${current.issuer}`;
      if (!daily.has(dayKey)) daily.set(dayKey, { flow: 0, funds: 0 });
      const row = daily.get(dayKey);
      row.flow += flowUsd;
      row.funds += 1;
      fundFlows.push({
        nav_date: day,
        issuer: current.issuer,
        ticker: current.ticker,
        currency: "USD",
        native_currency: currency,
        flow: flowUsd,
        flags: current.flags || [],
      });
    }
  }

  const rows = [...totals.entries()]
    .map(([issuer, flow]) => ({ issuer, currency: "USD", flow }))
    .sort((a, b) => a.issuer.localeCompare(b.issuer));
  warnings.sort();

  return {
    monday,
    friday,
    days,
    present: [...present].sort(),
    missing: days.filter((day) => !present.has(day)),
    rows,
    daily,
    fundFlows,
    warnings,
  };
}

export async function readFxCache(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw err;
  }
}

export async function loadUsdRates(dates, currencies, { cachePath, fetchImpl = fetch } = {}) {
  const cache = cachePath ? await readFxCache(cachePath) : {};
  const rates = new Map();
  let dirty = false;
  for (const currency of currencies) {
    if (!currency || currency === "USD") continue;
    for (const date of dates) {
      const key = `${currency}|${date}`;
      const cached = cache[key];
      if (finite(cached?.rate)) {
        rates.set(key, cached.rate);
        continue;
      }
      const res = await fetchImpl(`${FRANKFURTER}/${date}?from=${encodeURIComponent(currency)}&to=USD`);
      if (!res.ok) throw new Error(`Frankfurter ${currency} ${date} returned HTTP ${res.status}.`);
      const body = await res.json();
      const rate = body?.rates?.USD;
      if (!finite(rate)) throw new Error(`Frankfurter ${currency} ${date} had no USD rate.`);
      cache[key] = { rate, rate_date: body.date || date, source: "ECB" };
      rates.set(key, rate);
      dirty = true;
    }
  }
  if (dirty && cachePath) await writeFile(cachePath, `${JSON.stringify(cache, null, 2)}\n`);
  return (currency, date) => (currency === "USD" || !currency ? 1 : rates.get(`${currency}|${date}`) ?? null);
}

export function formatAmount(value) {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const [whole, frac] = abs.toFixed(2).split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${withCommas}.${frac}`;
}

export function renderSummary(summary, { funds = false } = {}) {
  const lines = [];
  lines.push(`Week of ${summary.monday} – ${summary.friday} (Mon–Fri), USD`);
  if (!summary.rows.length) lines.push("No flows. A day needs units on that NAV date and on an earlier date.");
  for (const row of summary.rows) {
    lines.push(`${row.issuer.padEnd(10)} USD  ${formatAmount(row.flow)}`);
  }
  lines.push(`Snapshots: ${summary.present.join(", ") || "none"}`);
  if (summary.missing.length) lines.push(`Missing weekdays: ${summary.missing.join(", ")}`);
  const dayLines = [...summary.daily.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [key, row] of dayLines) {
    const [day, issuer] = key.split("\t");
    lines.push(`${day}  ${issuer.padEnd(10)} USD  ${formatAmount(row.flow)}  (${row.funds} funds)`);
  }
  if (summary.warnings?.length) {
    lines.push(`Warnings: ${summary.warnings.length}`);
    for (const warning of summary.warnings) lines.push(`  ${warning}`);
  }
  if (funds) {
    for (const row of summary.fundFlows) {
      const flags = row.flags.length ? `  flags=${row.flags.join(",")}` : "";
      lines.push(`${row.nav_date}  ${row.issuer} ${row.ticker} USD ${formatAmount(row.flow)}${flags}`);
    }
  }
  return lines.join("\n");
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index < 0) return null;
  return process.argv[index + 1] || null;
}

async function main() {
  const dir = path.resolve(argValue("--dir") || path.join(process.cwd(), "data", "etp"));
  const docs = await loadDocs(dir);
  if (!docs.size) {
    console.log(`No ETP snapshots in ${dir}.`);
    return;
  }
  const latest = [...docs.keys()].sort().at(-1);
  const monday = argValue("--week") || mondayOf(latest);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday) || mondayOf(monday) !== monday) {
    throw new Error("--week must be a Monday, YYYY-MM-DD.");
  }
  const currencies = new Set();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (fund.currency && fund.currency !== "USD") currencies.add(fund.currency);
    }
  }
  const usdRate = await loadUsdRates(weekdays(monday), [...currencies], {
    cachePath: path.join(dir, "fx-usd.json"),
  });
  const summary = summarizeWeek(docs, monday, { usdRate });
  console.log(renderSummary(summary, { funds: process.argv.includes("--funds") }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
