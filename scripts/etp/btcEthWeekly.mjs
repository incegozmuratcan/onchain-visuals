/**
 * European BTC + ETH ETP weekly board.
 * An issuer is included when its week of Bitcoin and Ethereum data is usable.
 * CoinShares and WisdomTree need a complete product week. A missing issuer is
 * left off the totals and the footer. The card still builds when at least one
 * issuer remains. Day flow uses weekdayFlowBaseline from scripts/etp/flows.mjs.
 * WisdomTree publishes the daily flow itself; a blank WisdomTree flow is 0.
 */
import path from "node:path";
import { loadDocs } from "./store.mjs";
import { classifyFund, formatAum, latestCompletedWeek, periodLabel } from "./altcoin.mjs";
import { addDays, dailyFlow, loadUsdRates, weekdayFlowBaseline, weekdays } from "./flows.mjs";

const ISSUER_ORDER = ["21shares", "coinshares", "bitwise", "vaneck", "wisdomtree"];
const ISSUER_LABEL = {
  "21shares": "21Shares",
  bitwise: "Bitwise",
  vaneck: "VanEck",
  coinshares: "CoinShares",
  wisdomtree: "WisdomTree",
};
const WISDOMTREE_BTC_ETH = new Set(["BTCW SW", "ETHW SW", "LIST SW"]);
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
  if (fund?.issuer === "wisdomtree") {
    if (!WISDOMTREE_BTC_ETH.has(fund.ticker)) return null;
    if (fund.asset === "btc" || fund.ticker === "BTCW SW") return "btc";
    if (fund.asset === "eth" || fund.ticker === "ETHW SW" || fund.ticker === "LIST SW") return "eth";
    return null;
  }
  const classified = classifyFund(fund);
  if (classified.id === "btc" || classified.reason === "btc") return "btc";
  if (classified.id === "eth" || classified.reason === "eth") return "eth";
  return null;
}

function sortFunds(funds) {
  funds.sort((a, b) => (a.nav_date < b.nav_date ? -1 : a.nav_date > b.nav_date ? 1 : 0));
  return funds;
}

function seriesByFund(docs, tracked) {
  const byKey = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (!tracked.has(fund.issuer)) continue;
      const key = `${fund.issuer}\t${fund.ticker}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(fund);
    }
  }
  for (const funds of byKey.values()) sortFunds(funds);
  return byKey;
}

/**
 * True when every CoinShares Bitcoin and Ethereum product in the week has a
 * computable flow on all five weekdays. Monday still needs the prior Friday
 * snapshot. No such product means CoinShares stays off the card.
 */
export function coinsharesBtcEthReady(docs, monday, usdRate = () => 1) {
  const days = weekdays(monday);
  if (days.some((day) => !docs.has(day))) return false;
  const week = new Set(days);
  const byKey = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (fund.issuer !== "coinshares" || !assetId(fund)) continue;
      const key = `${assetId(fund)}\t${fund.ticker}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(fund);
    }
  }
  const active = [];
  for (const funds of byKey.values()) {
    if (!funds.some((fund) => week.has(fund.nav_date))) continue;
    active.push(sortFunds(funds));
  }
  if (!active.length) return false;
  for (const funds of active) {
    for (const day of days) {
      const index = funds.findIndex((fund) => fund.nav_date === day);
      if (index < 0) return false;
      const current = funds[index];
      if (!finite(current.units_outstanding) || !finite(current.nav_per_share)) return false;
      if ((current.flags || []).includes("missing_units")) return false;
      const prev = weekdayFlowBaseline(funds, index, monday);
      if (!prev || !finite(dailyFlow(prev, current))) return false;
      if (!finite(rateFor(current, day, usdRate))) return false;
    }
  }
  return true;
}

/**
 * WisdomTree is ready when each BTC/ETH product has a published flow on at
 * least one weekday. A blank cell is already stored as 0. A missing Friday
 * print does not drop the issuer.
 */
export function wisdomTreeBtcEthReady(docs, monday) {
  const days = new Set(weekdays(monday));
  const seen = new Set();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (fund.issuer !== "wisdomtree" || !WISDOMTREE_BTC_ETH.has(fund.ticker)) continue;
      if (!days.has(fund.nav_date)) continue;
      if (!finite(fund.flow)) return false;
      seen.add(fund.ticker);
    }
  }
  return [...WISDOMTREE_BTC_ETH].every((ticker) => seen.has(ticker));
}

function issuerHasBtcEthFlow(docs, monday, issuer, usdRate) {
  const tracked = new Set([issuer]);
  for (const asset of ["btc", "eth"]) {
    const { daySums } = collect(docs, monday, asset, usdRate, tracked);
    if (daySums.some((day) => day.any)) return true;
  }
  return false;
}

/** Issuers with usable BTC/ETH data for the week, in footer order. */
export function euBtcEthIssuers(docs, monday, usdRate = () => 1) {
  const ready = [];
  for (const issuer of ISSUER_ORDER) {
    if (issuer === "coinshares") {
      if (coinsharesBtcEthReady(docs, monday, usdRate)) ready.push(issuer);
      continue;
    }
    if (issuer === "wisdomtree") {
      if (wisdomTreeBtcEthReady(docs, monday)) ready.push(issuer);
      continue;
    }
    if (issuerHasBtcEthFlow(docs, monday, issuer, usdRate)) ready.push(issuer);
  }
  return ready;
}

function rateFor(fund, day, usdRate) {
  const currency = fund.currency || "USD";
  if (currency === "USD") return 1;
  const rate = usdRate(currency, day);
  return finite(rate) ? rate : null;
}

function issuerSet(docs, monday, asset, tracked) {
  const days = weekdays(monday);
  if (days.some((day) => !docs.has(day))) return null;
  const set = new Set();
  for (const day of days) {
    for (const fund of docs.get(day).funds || []) {
      if (!tracked.has(fund.issuer)) continue;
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

function collect(docs, monday, asset, usdRate, tracked) {
  const days = weekdays(monday);
  const daySums = days.map(() => ({ sum: 0, any: false }));
  const fundTotals = new Map();
  const missingRates = [];
  for (const funds of seriesByFund(docs, tracked).values()) {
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

function aumFor(docs, monday, asset, usdRate, tracked) {
  const latest = weekdays(monday).filter((day) => docs.has(day)).at(-1);
  const doc = latest ? docs.get(latest) : null;
  if (!doc) return null;
  let sum = 0;
  let any = false;
  for (const fund of doc.funds || []) {
    if (!tracked.has(fund.issuer) || assetId(fund) !== asset || !finite(fund.aum)) continue;
    const rate = rateFor(fund, latest, usdRate);
    if (!finite(rate)) continue;
    sum += fund.aum * rate;
    any = true;
  }
  return any ? sum : null;
}

function buildPanel(docs, monday, asset, usdRate, tracked) {
  const { daySums, fundTotals } = collect(docs, monday, asset, usdRate, tracked);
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
  const priorComparable =
    sameIssuers(issuerSet(docs, monday, asset, tracked), issuerSet(docs, priorMonday, asset, tracked)) &&
    (!tracked.has("coinshares") || coinsharesBtcEthReady(docs, priorMonday, usdRate)) &&
    (!tracked.has("wisdomtree") || wisdomTreeBtcEthReady(docs, priorMonday));
  if (priorComparable) {
    const priorDays = collect(docs, priorMonday, asset, usdRate, tracked).daySums;
    if (priorDays.some((day) => day.any)) {
      prior = priorDays.reduce((sum, day) => sum + (day.any ? day.sum : 0), 0);
    }
  }
  const aum = aumFor(docs, monday, asset, usdRate, tracked);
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
  const issuers = euBtcEthIssuers(docs, monday, usdRate);
  if (!issuers.length) {
    throw new Error(`EU BTC+ETH ETP week ${monday} has no issuer with valid data.`);
  }
  const tracked = new Set(issuers);
  const coinsharesIncluded = tracked.has("coinshares");
  return {
    monday,
    friday,
    periodLabel: periodLabel(monday, friday),
    coinsharesIncluded,
    issuers,
    panels: [
      buildPanel(docs, monday, "btc", usdRate, tracked),
      buildPanel(docs, monday, "eth", usdRate, tracked),
    ],
  };
}

export async function buildEuBtcEthBoardFromDir(dir, { now = new Date() } = {}) {
  const docs = await loadDocs(dir);
  const monday = latestCompletedWeek(now);
  const dates = [...new Set([...weekdays(monday), ...weekdays(addDays(monday, -7)), addDays(monday, -3)])];
  const currencies = new Set();
  for (const date of dates) {
    for (const fund of docs.get(date)?.funds || []) {
      if (!ISSUER_ORDER.includes(fund.issuer)) continue;
      if (!assetId(fund)) continue;
      if (fund.currency && fund.currency !== "USD") currencies.add(fund.currency);
    }
  }
  const usdRate = currencies.size
    ? await loadUsdRates(dates, [...currencies], { cachePath: path.join(dir, "fx-usd.json") })
    : () => 1;
  return buildEuBtcEthBoard(docs, { now, usdRate });
}
