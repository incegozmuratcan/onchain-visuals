#!/usr/bin/env node
/**
 * Daily ETP flow from saved snapshots.
 * flow = (units_t − units_{t−1}) × NAV_t
 * VanEck prints units rounded to 1,000, so a |flow| below 1,000×NAV is 0.
 * Prints a Monday–Friday summary per issuer. Does not post anywhere.
 *
 * Usage: node scripts/etp/flows.mjs [--dir data/etp] [--week YYYY-MM-DD] [--funds]
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadDocs } from "./store.mjs";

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

export function summarizeWeek(docs, monday) {
  const days = weekdays(monday);
  const daySet = new Set(days);
  const present = new Set([...docs.keys()].filter((date) => daySet.has(date)));
  const series = seriesFromDocs(docs);
  const totals = new Map();
  const daily = new Map();
  let fundFlows = [];

  for (const funds of series.values()) {
    for (const day of days) {
      const index = funds.findIndex((fund) => fund.nav_date === day);
      if (index < 0) continue;
      const current = funds[index];
      const prev = index > 0 ? funds[index - 1] : null;
      const flow = dailyFlow(prev, current);
      if (flow == null) continue;
      const bucket = `${current.issuer}\t${current.currency || ""}`;
      totals.set(bucket, (totals.get(bucket) || 0) + flow);
      const dayKey = `${day}\t${bucket}`;
      if (!daily.has(dayKey)) daily.set(dayKey, { flow: 0, funds: 0 });
      const row = daily.get(dayKey);
      row.flow += flow;
      row.funds += 1;
      fundFlows.push({
        nav_date: day,
        issuer: current.issuer,
        ticker: current.ticker,
        currency: current.currency,
        flow,
        flags: current.flags || [],
      });
    }
  }

  const rows = [...totals.entries()]
    .map(([bucket, flow]) => {
      const [issuer, currency] = bucket.split("\t");
      return { issuer, currency, flow };
    })
    .sort((a, b) => (a.issuer === b.issuer ? a.currency.localeCompare(b.currency) : a.issuer.localeCompare(b.issuer)));

  return {
    monday,
    friday: addDays(monday, 4),
    days,
    present: [...present].sort(),
    missing: days.filter((day) => !present.has(day)),
    rows,
    daily,
    fundFlows,
  };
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
  lines.push(`Week of ${summary.monday} – ${summary.friday} (Mon–Fri)`);
  if (!summary.rows.length) lines.push("No flows. A day needs units on that NAV date and on an earlier date.");
  for (const row of summary.rows) {
    lines.push(`${row.issuer.padEnd(10)} ${row.currency.padEnd(4)} ${formatAmount(row.flow)}`);
  }
  lines.push(`Snapshots: ${summary.present.join(", ") || "none"}`);
  if (summary.missing.length) lines.push(`Missing weekdays: ${summary.missing.join(", ")}`);
  const dayLines = [...summary.daily.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [key, row] of dayLines) {
    const [day, issuer, currency] = key.split("\t");
    lines.push(`${day}  ${issuer.padEnd(10)} ${currency.padEnd(4)} ${formatAmount(row.flow)}  (${row.funds} funds)`);
  }
  if (funds) {
    for (const row of summary.fundFlows) {
      const flags = row.flags.length ? `  flags=${row.flags.join(",")}` : "";
      lines.push(
        `${row.nav_date}  ${row.issuer} ${row.ticker} ${row.currency || ""} ${formatAmount(row.flow)}${flags}`,
      );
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
  const summary = summarizeWeek(docs, monday);
  console.log(renderSummary(summary, { funds: process.argv.includes("--funds") }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
