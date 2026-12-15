/**
 * European BTC + ETH ETP weekly board.
 * Tracked issuers: 21Shares, Bitwise, VanEck. CoinShares stays off this card
 * while its flows cannot be computed. No note is printed on the card.
 * Day flow uses weekdayFlowBaseline from scripts/etp/flows.mjs: Tuesday–Friday
 * stay inside the week, and Monday uses the prior Friday snapshot when it exists.
 */
import path from "node:path";
import { loadDocs } from "./store.mjs";
import { classifyFund, formatAum, latestCompletedWeek, periodLabel } from "./altcoin.mjs";
import { addDays, dailyFlow, loadUsdRates, weekdayFlowBaseline, weekdays } from "./flows.mjs";

const TRACKED = new Set(["21shares", "bitwise", "vaneck"]);
const ISSUER_LABEL = {
  "21shares": "21Shares",
  bitwise: "Bitwise",
  vaneck: "VanEck",
};
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function formatPanelFlow(value) {
  if (!finite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1e9) {
    const n = abs / 1e9;
    const digits = n >= 10 ? 0 : 2;
    return `${sign}$${n.toFixed(digits)}B`;
  }
  return `${sign}$${(abs / 1e6).toFixed(1)}M`;
}

function assetId(fund) {
  const classified = classifyFund(fund);
  if (classified.id === "btc" || classified.reason === "btc") return "btc";
  if (classified.id === "eth" || classified.reason === "eth") return "eth";
  return null;
}

function seriesByFund(docs) {
  const byKey = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (!TRACKED.has(fund.issuer)) continue;
      const key = `${fund.issuer}\t${fund.ticker}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(fund);
    }
  }
  for (const funds of byKey.values()) {
    funds.sort((a, b) => (a.nav_date < b.nav_date ? -1 : a.nav_date > b.nav_date ? 1 : 0));
  }
  return byKey;
}

function rateFor(fund, day, usdRate) {
  const currency = fund.currency || "USD";
  if (currency === "USD") return 1;
  const rate = usdRate(currency, day);
  return finite(rate) ? rate : null;
}

function issuerSet(docs, monday, asset) {
  const days = weekdays(monday);
  if (days.some((day) => !docs.has(day))) return null;
  const set = new Set();
  for (const day of days) {
    for (const fund of docs.get(day).funds || []) {
      if (!TRACKED.has(fund.issuer)) continue;
      if (assetId(fund) !== asset) continue;
      set.add(fund.issuer);
    }
  }
  return set;
}

function sameIssuers(left, right) {
  if (!left || !right || left.size === 0 || left.size !== right.size) return false;
  for (const issuer of left) {
    if (!right.has(issuer)) return false;
  }
  return true;
}

function collect(docs, monday, asset, usdRate) {
  const days = weekdays(monday);
  const daySums = days.map(() => ({ sum: 0, any: false }));
  const fundTotals = new Map();
  const missingRates = [];
  for (const funds of seriesByFund(docs).values()) {
    if (assetId(funds[0]) !== asset) continue;
    let total = 0;
    let any = false;
    for (let index = 0; index < funds.length; index += 1) {
      const current = funds[index];
      const dayIndex = days.indexOf(current.nav_date);
      if (dayIndex < 0) continue;
      const prev = weekdayFlowBaseline(funds, index, monday);
      if (!prev) continue;
      const flow = dailyFlow(prev, current);
      if (!finite(flow)) continue;
      const rate = rateFor(current, current.nav_date, usdRate);
      if (!finite(rate)) {
        missingRates.push(`${current.issuer} ${current.ticker} ${current.nav_date}`);
        continue;
      }
      const usd = flow * rate;
      daySums[dayIndex].sum += usd;
      daySums[dayIndex].any = true;
      total += usd;
      any = true;
    }
    if (!any) continue;
    const sample = funds[0];
    fundTotals.set(`${sample.issuer}\t${sample.ticker}`, {
      ticker: sample.ticker,
      issuer: sample.issuer,
      name: ISSUER_LABEL[sample.issuer] || sample.issuer,
      flow: total,
    });
  }
  if (missingRates.length) {
    throw new Error(`EU BTC+ETH ETP week ${monday} is missing a USD rate (${missingRates[0]}).`);
  }
  return { daySums, fundTotals };
}

function aumFor(docs, monday, asset, usdRate) {
  const latest = weekdays(monday).filter((day) => docs.has(day)).at(-1);
  const doc = latest ? docs.get(latest) : null;
  if (!doc) return null;
  let sum = 0;
  let any = false;
  for (const fund of doc.funds || []) {
    if (!TRACKED.has(fund.issuer) || assetId(fund) !== asset || !finite(fund.aum)) continue;
    const rate = rateFor(fund, latest, usdRate);
    if (!finite(rate)) continue;
    sum += fund.aum * rate;
    any = true;
  }
  return any ? sum : null;
}

function buildPanel(docs, monday, asset, usdRate) {
  const { daySums, fundTotals } = collect(docs, monday, asset, usdRate);
  if (!daySums.some((day) => day.any)) {
    throw new Error(`EU ${asset.toUpperCase()} ETP week ${monday} has no computable daily flows.`);
  }
  const net = daySums.reduce((sum, day) => sum + (day.any ? day.sum : 0), 0);
  const days = weekdays(monday).map((date, index) => ({
    date,
    label: DAY_LABELS[index],
    value: daySums[index].any ? daySums[index].sum : null,
    formattedValue: daySums[index].any ? formatPanelFlow(daySums[index].sum) : "—",
  }));
  const funds = [...fundTotals.values()]
    .filter((row) => row.flow !== 0)
    .sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow) || a.ticker.localeCompare(b.ticker))
    .slice(0, 3)
    .map((row) => ({ ...row, formattedValue: formatPanelFlow(row.flow) }));
  const inflowFunds = [...fundTotals.values()]
    .filter((row) => row.flow > 0)
    .sort((a, b) => b.flow - a.flow || a.ticker.localeCompare(b.ticker));
  const priorMonday = addDays(monday, -7);
  let prior = null;
  if (sameIssuers(issuerSet(docs, monday, asset), issuerSet(docs, priorMonday, asset))) {
    const priorDays = collect(docs, priorMonday, asset, usdRate).daySums;
    if (priorDays.some((day) => day.any)) {
      prior = priorDays.reduce((sum, day) => sum + (day.any ? day.sum : 0), 0);
    }
  }
  const aum = aumFor(docs, monday, asset, usdRate);
  return {
    asset: asset === "eth" ? "ETH" : "BTC",
    periodLabel: periodLabel(monday, addDays(monday, 4)),
    metricLabel: net < 0 ? "Net outflow" : "Net inflow",
    netFlow: net,
    formattedNet: formatPanelFlow(net),
    priorWeek: finite(prior)
      ? { value: prior, formattedValue: formatPanelFlow(prior) }
      : { value: null, formattedValue: "—" },
    aum,
    formattedAum: formatAum(aum),
    days,
    funds,
    inflowFunds,
  };
}

export function buildEuBtcEthBoard(docs, { now = new Date(), usdRate = () => 1 } = {}) {
  if (!docs || !docs.size) throw new Error("EU BTC+ETH ETP card has no snapshots.");
  const monday = latestCompletedWeek(now);
  const friday = addDays(monday, 4);
  const missing = weekdays(monday).filter((day) => !docs.has(day));
  if (missing.length) {
    throw new Error(`EU BTC+ETH ETP week ${monday} is missing ${missing.join(", ")}.`);
  }
  return {
    monday,
    friday,
    periodLabel: periodLabel(monday, friday),
    panels: [buildPanel(docs, monday, "btc", usdRate), buildPanel(docs, monday, "eth", usdRate)],
  };
}

export async function buildEuBtcEthBoardFromDir(dir, { now = new Date() } = {}) {
  const docs = await loadDocs(dir);
  const monday = latestCompletedWeek(now);
  const dates = [...new Set([...weekdays(monday), ...weekdays(addDays(monday, -7)), addDays(monday, -3)])];
  const currencies = new Set();
  for (const date of dates) {
    for (const fund of docs.get(date)?.funds || []) {
      if (!TRACKED.has(fund.issuer)) continue;
      if (!assetId(fund)) continue;
      if (fund.currency && fund.currency !== "USD") currencies.add(fund.currency);
    }
  }
  const usdRate = currencies.size
    ? await loadUsdRates(dates, [...currencies], { cachePath: path.join(dir, "fx-usd.json") })
    : () => 1;
  return buildEuBtcEthBoard(docs, { now, usdRate });
}
