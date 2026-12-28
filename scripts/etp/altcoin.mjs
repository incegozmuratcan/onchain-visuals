/**
 * Weekly European altcoin ETP board.
 * Flow is the existing daily formula in scripts/etp/flows.mjs:
 *   flow = (units_t − units_{t−1}) × NAV_t
 *   VanEck |flow| below 1,000×NAV is 0.
 * Tuesday–Friday count only when the previous units baseline is also inside
 * that Monday–Friday week. Monday's flow is (Monday units − prior Friday
 * units) × Monday NAV when that prior Friday snapshot exists for the ETP.
 * Otherwise Monday stays out of the total.
 * CHF ABBA is excluded. Bitcoin and Ethereum products are excluded.
 * Baskets and indexes are not a single altcoin. Missing numbers are not
 * filled with zero, except a blank WisdomTree daily flow cell, which is 0.
 * A week with no snapshot file, or a non-USD fund that has no ECB rate,
 * throws so the card is not drawn. An issuer whose week cannot be computed
 * is left out. The card still builds when at least one issuer remains.
 */
import path from "node:path";
import { loadDocs } from "./store.mjs";
import { addDays, dailyFlow, loadUsdRates, mondayOf, weekdayFlowBaseline, weekdays } from "./flows.mjs";

const DISPLAY = {
  xrp: "Ripple",
  sol: "Solana",
  pol: "Polygon",
  hype: "Hyperliquid",
  algo: "Algorand",
  doge: "Dogecoin",
  near: "NEAR",
  tao: "Bittensor",
  arb: "Arbitrum",
  hbar: "Hedera",
  ada: "Cardano",
  avax: "Avalanche",
  link: "Chainlink",
  ltc: "Litecoin",
  uni: "Uniswap",
  bnb: "BNB",
  xlm: "Stellar",
  sui: "Sui",
  trx: "Tron",
  xtz: "Tezos",
  atom: "Cosmos",
  inj: "Injective",
  apt: "Aptos",
  tia: "Celestia",
  dot: "Polkadot",
  op: "Optimism",
  aave: "Aave",
  cro: "Cronos",
  gram: "Gram",
  zec: "Zcash",
  sei: "Sei",
  fet: "Artificial Superintelligence",
  ldo: "Lido DAO",
  jup: "Jupiter",
  ondo: "Ondo",
  pendle: "Pendle",
  pyth: "Pyth",
  ray: "Raydium",
  render: "Render",
  stx: "Stacks",
  morpho: "Morpho",
  syrup: "Maple",
  xdc: "XDC",
  ena: "Ethena",
  ethfi: "ether.fi",
  lite: "Lighter",
  cc: "Canton",
  ton: "Ton",
  btc: "Bitcoin",
  eth: "Ethereum",
};

const EXCLUDE_IDS = new Set(["btc", "eth"]);
const ISSUER_ORDER = ["21shares", "coinshares", "bitwise", "vaneck", "wisdomtree"];
const WISDOMTREE_ALTCOINS = ["SOLW SW", "XRPW SW", "XLMW SW", "ADAW SW", "DOTW SW"];

/** Longer names first so "polkadot" is not read as "pol" and "litecoin" is not "lite". */
const NAME_RULES = [
  [/bitcoin/i, "btc"],
  [/ethereum|ether tracker/i, "eth"],
  [/ether\.fi/i, "ethfi"],
  [/\bxrp\b|ripple/i, "xrp"],
  [/solana|\bsol\b/i, "sol"],
  [/hyperliquid|\bhype\b/i, "hype"],
  [/polkadot/i, "dot"],
  [/polygon|\bpol\b/i, "pol"],
  [/algorand/i, "algo"],
  [/dogecoin|\bdoge\b/i, "doge"],
  [/\bnear\b/i, "near"],
  [/bittensor|\btao\b/i, "tao"],
  [/arbitrum/i, "arb"],
  [/hedera/i, "hbar"],
  [/cardano|\bada\b/i, "ada"],
  [/avalanche|\bavax\b/i, "avax"],
  [/chainlink|\blink\b/i, "link"],
  [/litecoin/i, "ltc"],
  [/lighter/i, "lite"],
  [/uniswap/i, "uni"],
  [/\bbnb\b|binance/i, "bnb"],
  [/stellar|\bxlm\b/i, "xlm"],
  [/\bsui\b/i, "sui"],
  [/\btron\b|\btrx\b/i, "trx"],
  [/tezos|\bxtz\b/i, "xtz"],
  [/cosmos/i, "atom"],
  [/injective/i, "inj"],
  [/aptos/i, "apt"],
  [/celestia|\btia\b/i, "tia"],
  [/optimism/i, "op"],
  [/\baave\b/i, "aave"],
  [/cronos/i, "cro"],
  [/\bgram\b/i, "gram"],
  [/zcash/i, "zec"],
  [/\bsei\b/i, "sei"],
  [/superintelligence|\bfet\b/i, "fet"],
  [/lido/i, "ldo"],
  [/jupiter/i, "jup"],
  [/\bondo\b/i, "ondo"],
  [/pendle/i, "pendle"],
  [/\bpyth\b/i, "pyth"],
  [/raydium/i, "ray"],
  [/render/i, "render"],
  [/stacks/i, "stx"],
  [/morpho/i, "morpho"],
  [/maple/i, "syrup"],
  [/\bxdc\b/i, "xdc"],
  [/ethena/i, "ena"],
  [/canton/i, "cc"],
  [/\bton\b/i, "ton"],
];

const BASKET_RE = /basket|index|leaders|select\s+\d+|bitcoin\s*(?:&|and)\s*gold|winners|yield|synthetic|msci|finanzen|ucits/i;

const STATIC_LOGOS = {
  xrp: { url: "/logos/altcoin-etp/xrp.jpg", plain: false },
  sol: { url: "/logos/altcoin-etp/sol.png", plain: false },
  pol: { url: "/logos/altcoin-etp/pol.png", plain: false },
  hype: { url: "/logos/altcoin-etp/hype.png", plain: false },
  algo: { url: "/logos/altcoin-etp/algo.svg", plain: false },
  doge: { url: "/logos/altcoin-etp/doge.webp", plain: false },
  near: { url: "/logos/altcoin-etp/near.svg", plain: true },
  tao: { url: "/logos/altcoin-etp/tao.svg", plain: false },
  arb: { url: "/logos/altcoin-etp/arb.png", plain: false },
  hbar: { url: "/logos/altcoin-etp/hbar.svg", plain: true },
};

const LOGO_KEYS = {
  xrp: "xrp",
  sol: "solana",
  pol: "polygon",
  hype: "hyperliquid l1",
  algo: "algorand",
  doge: "dogecoin",
  near: "near",
  tao: "bittensor",
  arb: "arbitrum",
  hbar: "hedera",
  ada: "cardano",
  avax: "avalanche",
  link: "chainlink",
  ltc: "litecoin",
  uni: "uniswap",
  bnb: "bsc",
  xlm: "stellar",
  sui: "sui",
  trx: "tron",
  xtz: "tezos",
  atom: "cosmos",
  dot: "polkadot",
  op: "optimism",
  aave: "aave",
  cro: "cronos",
  zec: "zcash",
  apt: "aptos",
  inj: "injective",
  stx: "stacks",
};

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function utcDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatIso(date) {
  return date.toISOString().slice(0, 10);
}

export function todayIso(now = new Date()) {
  return formatIso(now);
}

/** Last Monday–Friday week whose Friday is already over. */
export function latestCompletedWeek(now = new Date()) {
  const today = todayIso(now);
  const thisMonday = mondayOf(today);
  const thisFriday = addDays(thisMonday, 4);
  const friday = today > thisFriday ? thisFriday : addDays(thisFriday, -7);
  return mondayOf(friday);
}

const WISDOMTREE_ALT_IDS = {
  "SOLW SW": "sol",
  "XRPW SW": "xrp",
  "XLMW SW": "xlm",
  "ADAW SW": "ada",
  "DOTW SW": "dot",
};

export function classifyFund(fund) {
  const ticker = String(fund?.ticker || "");
  const name = String(fund?.name || "");
  const currency = String(fund?.currency || "USD");
  if (fund?.issuer === "wisdomtree") {
    if (ticker === "BTCW SW") return { exclude: true, reason: "btc", id: "btc" };
    if (ticker === "ETHW SW" || ticker === "LIST SW") return { exclude: true, reason: "eth", id: "eth" };
    const id = WISDOMTREE_ALT_IDS[ticker];
    if (!id) return { exclude: true, reason: "untracked" };
    return { exclude: false, id, name: DISPLAY[id] || id };
  }
  if (ticker === "ABBA" || (currency === "CHF" && /bitcoin ethereum/i.test(name))) {
    return { exclude: true, reason: "chf-abba" };
  }
  if (BASKET_RE.test(name) || (fund?.asset && String(fund.asset).includes(";")) || fund?.product_type === "Index" || fund?.product_type === "UCITS") {
    return { exclude: true, reason: "basket" };
  }
  let id = null;
  for (const [pattern, assetId] of NAME_RULES) {
    if (pattern.test(name) || pattern.test(ticker)) {
      id = assetId;
      break;
    }
  }
  if (!id && fund?.asset && !String(fund.asset).includes(";")) {
    const code = String(fund.asset).toLowerCase();
    if (DISPLAY[code]) id = code;
    if (code === "alg") id = "algo";
    if (code === "hype") id = "hype";
  }
  if (!id) return { exclude: true, reason: "unclassified" };
  if (EXCLUDE_IDS.has(id)) return { exclude: true, reason: id, id };
  return { exclude: false, id, name: DISPLAY[id] || id };
}

export function resolveAltcoinLogo(assetId, { approvedUrl = null, cachedUrl = null } = {}) {
  if (approvedUrl) return { logo: approvedUrl, logoPlain: false, logoSource: "approved" };
  if (cachedUrl) return { logo: cachedUrl, logoPlain: false, logoSource: "cache" };
  const fixed = STATIC_LOGOS[assetId];
  if (fixed) return { logo: fixed.url, logoPlain: fixed.plain, logoSource: "fixed" };
  const key = LOGO_KEYS[assetId] || assetId;
  return {
    logo: `https://icons.llamao.fi/icons/chains/rsz_${encodeURIComponent(key)}?w=96`,
    logoPlain: false,
    logoSource: "defillama",
  };
}

export function formatAltcoinMillions(value, digits) {
  if (!finite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  return `${sign}$${(abs / 1e6).toFixed(digits)}M`;
}

export function formatFlow(value) {
  return formatAltcoinMillions(value, 2);
}

export function formatAum(value) {
  if (!finite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e9) {
    const n = abs / 1e9;
    return `$${n >= 10 ? Math.round(n) : n.toFixed(1)}B`;
  }
  const n = abs / 1e6;
  return `$${n >= 10 ? Math.round(n) : n.toFixed(1)}M`;
}

export function periodLabel(monday, friday) {
  const start = utcDate(monday);
  const end = utcDate(friday);
  const startMonth = MONTHS[start.getUTCMonth()];
  const endMonth = MONTHS[end.getUTCMonth()];
  if (startMonth === endMonth) return `${startMonth} ${start.getUTCDate()}–${end.getUTCDate()}`;
  return `${startMonth} ${start.getUTCDate()}–${endMonth} ${end.getUTCDate()}`;
}

function priorHint(current, prior) {
  if (!finite(current) || !finite(prior)) return null;
  if (Math.abs(current - prior) < 500) return null;
  const currentOut = current < 0;
  const priorOut = prior < 0;
  if (currentOut && priorOut) {
    return Math.abs(current) < Math.abs(prior) ? "▲ smaller outflow this week" : "▼ larger outflow this week";
  }
  if (!currentOut && !priorOut) {
    return current > prior ? "▲ larger inflow this week" : "▼ smaller inflow this week";
  }
  if (!currentOut && priorOut) return "▲ inflow after last week's outflow";
  return "▼ outflow after last week's inflow";
}

function rateFor(fund, day, usdRate) {
  const currency = fund.currency || "USD";
  if (currency === "USD") return 1;
  const rate = usdRate(currency, day);
  return finite(rate) ? rate : null;
}

function weekdayFilesMissing(docs, monday) {
  return weekdays(monday).filter((day) => !docs.has(day));
}

function seriesByFund(docs) {
  const byKey = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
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

function wisdomTreeAltcoinReady(docs, monday) {
  const days = new Set(weekdays(monday));
  const seen = new Set();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (fund.issuer !== "wisdomtree" || !WISDOMTREE_ALTCOINS.includes(fund.ticker)) continue;
      if (!days.has(fund.nav_date)) continue;
      if (!finite(fund.flow)) return false;
      seen.add(fund.ticker);
    }
  }
  return WISDOMTREE_ALTCOINS.every((ticker) => seen.has(ticker));
}

function issuerHasAltcoinPrint(docs, monday, issuer) {
  for (const day of weekdays(monday)) {
    const doc = docs.get(day);
    if (!doc) continue;
    for (const fund of doc.funds || []) {
      if (fund.issuer !== issuer) continue;
      if (classifyFund(fund).exclude) continue;
      return true;
    }
  }
  return false;
}

/** Issuers with usable altcoin data for the week, in footer order. */
export function altcoinIssuers(docs, monday) {
  const ready = [];
  for (const issuer of ISSUER_ORDER) {
    if (issuer === "coinshares") {
      if (coinsharesFlowsStatus(docs, monday).ok) ready.push(issuer);
      continue;
    }
    if (issuer === "wisdomtree") {
      if (wisdomTreeAltcoinReady(docs, monday)) ready.push(issuer);
      continue;
    }
    if (issuerHasAltcoinPrint(docs, monday, issuer)) ready.push(issuer);
  }
  return ready;
}

function docsForIssuers(docs, issuers) {
  const allowed = new Set(issuers);
  const next = new Map();
  for (const [date, doc] of docs) {
    next.set(date, {
      ...doc,
      funds: (doc.funds || []).filter((fund) => allowed.has(fund.issuer)),
    });
  }
  return next;
}

function issuersInWeek(docs, monday) {
  const set = new Set();
  for (const day of weekdays(monday)) {
    const doc = docs.get(day);
    if (!doc) continue;
    for (const fund of doc.funds || []) {
      if (classifyFund(fund).exclude) continue;
      set.add(fund.issuer);
    }
  }
  return set;
}

/** Prior week is a number only when every current-week altcoin issuer is present on every prior weekday. */
function priorIsComparable(docs, monday, priorMonday) {
  if (weekdayFilesMissing(docs, priorMonday).length) return false;
  const current = issuersInWeek(docs, monday);
  if (!current.size) return false;
  for (const issuer of current) {
    for (const day of weekdays(priorMonday)) {
      const doc = docs.get(day);
      const present = (doc?.funds || []).some((fund) => fund.issuer === issuer && !classifyFund(fund).exclude);
      if (!present) return false;
    }
  }
  return true;
}

/**
 * Altcoin X posts only when every CoinShares altcoin in the week can produce
 * a flow. A missing units print, or a day with no baseline (Monday needs the
 * prior Friday snapshot), means the flow cannot be computed.
 */
export function coinsharesFlowsStatus(docs, monday) {
  const days = weekdays(monday);
  const gaps = [];
  let seen = 0;
  for (const funds of seriesByFund(docs).values()) {
    const asset = classifyFund(funds[0]);
    if (funds[0]?.issuer !== "coinshares" || asset.exclude) continue;
    for (let index = 0; index < funds.length; index += 1) {
      const current = funds[index];
      if (!days.includes(current.nav_date)) continue;
      seen += 1;
      const unitsOk = finite(current.units_outstanding) && finite(current.nav_per_share);
      const missingUnits = (current.flags || []).includes("missing_units");
      if (!unitsOk || missingUnits) {
        gaps.push(`${current.ticker} ${current.nav_date} has no units`);
        continue;
      }
      if (!weekdayFlowBaseline(funds, index, monday)) {
        gaps.push(`${current.ticker} ${current.nav_date} has no prior units baseline`);
      }
    }
  }
  if (!seen) {
    return {
      ok: false,
      reason: `CoinShares altcoin flows cannot be computed for the week of ${monday}: no CoinShares altcoin products in the snapshots.`,
    };
  }
  if (gaps.length) {
    const shown = gaps.slice(0, 4).join("; ");
    const more = gaps.length > 4 ? `; and ${gaps.length - 4} more` : "";
    return {
      ok: false,
      reason: `CoinShares altcoin flows cannot be computed for the week of ${monday}: ${shown}${more}.`,
    };
  }
  return { ok: true, reason: null };
}

function flowsByAsset(docs, monday, usdRate) {
  const days = new Set(weekdays(monday));
  const totals = new Map();
  const issuers = new Map();
  const unclassified = [];
  const missingRates = [];
  for (const funds of seriesByFund(docs).values()) {
    const asset = classifyFund(funds[0]);
    for (let index = 0; index < funds.length; index += 1) {
      const current = funds[index];
      if (!days.has(current.nav_date)) continue;
      const prev = weekdayFlowBaseline(funds, index, monday);
      if (!prev) continue;
      const flow = dailyFlow(prev, current);
      if (!finite(flow) || flow === 0) continue;
      if (asset.exclude) {
        if (asset.reason === "unclassified") unclassified.push(`${current.issuer} ${current.ticker}`);
        continue;
      }
      const rate = rateFor(current, current.nav_date, usdRate);
      if (!finite(rate)) {
        missingRates.push(`${current.issuer} ${current.ticker} ${current.nav_date}`);
        continue;
      }
      totals.set(asset.id, (totals.get(asset.id) || 0) + flow * rate);
      if (!issuers.has(asset.id)) issuers.set(asset.id, new Set());
      issuers.get(asset.id).add(current.issuer);
    }
  }
  if (missingRates.length) {
    throw new Error(`Altcoin ETP week ${monday} is missing a USD rate (${missingRates[0]}).`);
  }
  return { totals, issuers, unclassified };
}

function aumByAsset(docs, monday, usdRate) {
  const latest = new Map();
  for (const day of weekdays(monday)) {
    const doc = docs.get(day);
    if (!doc) continue;
    for (const fund of doc.funds || []) {
      const asset = classifyFund(fund);
      if (asset.exclude) continue;
      if (!finite(fund.aum)) continue;
      const rate = rateFor(fund, day, usdRate);
      if (!finite(rate)) continue;
      const key = `${fund.issuer}\t${fund.ticker}`;
      const prev = latest.get(key);
      if (prev && prev.date > day) continue;
      latest.set(key, { date: day, asset: asset.id, name: asset.name, aum: fund.aum * rate, issuer: fund.issuer });
    }
  }
  const sums = new Map();
  const issuers = new Map();
  for (const row of latest.values()) {
    sums.set(row.asset, (sums.get(row.asset) || 0) + row.aum);
    if (!issuers.has(row.asset)) issuers.set(row.asset, new Set());
    issuers.get(row.asset).add(row.issuer);
  }
  return { sums, issuers };
}

function topBoard(flows, aums) {
  const ids = new Set([...flows.totals.keys(), ...aums.sums.keys()]);
  const ranked = [...ids]
    .map((id) => ({
      id,
      name: DISPLAY[id] || id,
      flow: flows.totals.get(id) || 0,
      hasFlow: flows.totals.has(id),
      aum: aums.sums.get(id) ?? null,
    }))
    .filter((row) => row.hasFlow && row.flow !== 0)
    .sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow) || a.name.localeCompare(b.name));
  let inflows = 0;
  let outflows = 0;
  for (const row of ranked) {
    if (row.flow > 0) inflows += row.flow;
    else outflows += row.flow;
  }
  const displayed = ranked.slice(0, 10);
  const maxAbs = Math.max(...displayed.map((row) => Math.abs(row.flow)), 0);
  const topIn = displayed.filter((row) => row.flow > 0).sort((a, b) => b.flow - a.flow)[0]?.id || null;
  const topOut = displayed.filter((row) => row.flow < 0).sort((a, b) => a.flow - b.flow)[0]?.id || null;
  return {
    rows: displayed.map((row) => ({
      ...row,
      bar: maxAbs > 0 ? Math.sqrt(Math.abs(row.flow) / maxAbs) : 0,
      topIn: row.id === topIn,
      topOut: row.id === topOut,
    })),
    net: inflows + outflows,
    inflows,
    outflows,
    inflowCount: ranked.filter((row) => row.flow > 0).length,
    outflowCount: ranked.filter((row) => row.flow < 0).length,
  };
}

export function buildAltcoinBoard(docs, { now = new Date(), usdRate = () => 1, logos = () => ({}) } = {}) {
  if (!docs || !docs.size) throw new Error("Altcoin ETP card has no snapshots.");
  const monday = latestCompletedWeek(now);
  const friday = addDays(monday, 4);
  const missing = weekdayFilesMissing(docs, monday);
  if (missing.length) {
    throw new Error(`Altcoin ETP week ${monday} is missing ${missing.join(", ")}.`);
  }
  const issuers = altcoinIssuers(docs, monday);
  if (!issuers.length) {
    throw new Error(`Altcoin ETP week ${monday} has no issuer with valid data.`);
  }
  const scoped = docsForIssuers(docs, issuers);
  const flows = flowsByAsset(scoped, monday, usdRate);
  const aums = aumByAsset(scoped, monday, usdRate);
  const board = topBoard(flows, aums);
  if (!board.rows.length) throw new Error(`Altcoin ETP week ${monday} has no altcoin flows.`);

  const inflowLeaders = [...flows.totals.entries()]
    .filter(([, flow]) => flow > 0)
    .map(([id, flow]) => ({ id, name: DISPLAY[id] || id, flow }))
    .sort((a, b) => b.flow - a.flow || a.name.localeCompare(b.name));
  let totalOutflow = 0;
  for (const flow of flows.totals.values()) {
    if (flow < 0) totalOutflow += flow;
  }

  const priorMonday = addDays(monday, -7);
  let prior = null;
  if (priorIsComparable(scoped, monday, priorMonday)) {
    const priorDocs = docsForIssuers(docs, issuers);
    const priorBoard = topBoard(flowsByAsset(priorDocs, priorMonday, usdRate), aumByAsset(priorDocs, priorMonday, usdRate));
    if (priorBoard.rows.length) prior = priorBoard.net;
  }

  const rows = board.rows.map((row) => {
    const logo = resolveAltcoinLogo(row.id, logos(row) || {});
    return {
      id: row.id,
      name: row.name,
      flow: row.flow,
      formattedFlow: formatFlow(row.flow),
      aum: row.aum,
      formattedAum: formatAum(row.aum),
      bar: row.bar,
      topIn: row.topIn,
      topOut: row.topOut,
      logo: logo.logo,
      logoPlain: logo.logoPlain,
      logoSource: logo.logoSource,
    };
  });

  return {
    monday,
    friday,
    periodLabel: periodLabel(monday, friday),
    net: board.net,
    formattedNet: formatFlow(board.net),
    metricLabel: board.net < 0 ? "Net outflow" : board.net > 0 ? "Net inflow" : "Net flow",
    inflows: board.inflows,
    outflows: board.outflows,
    formattedIn: formatFlow(board.inflows),
    formattedOut: formatFlow(board.outflows),
    inflowCount: board.inflowCount,
    outflowCount: board.outflowCount,
    prior: finite(prior)
      ? { value: prior, formattedValue: formatFlow(prior), hint: priorHint(board.net, prior) }
      : { value: null, formattedValue: "—", hint: null },
    inflowLeaders,
    totalOutflow,
    rows,
    issuers,
    warnings: flows.unclassified.map((item) => `unclassified ${item}`),
  };
}

export async function buildAltcoinBoardFromDir(dir, { now = new Date(), logos = () => ({}) } = {}) {
  const docs = await loadDocs(dir);
  const monday = latestCompletedWeek(now);
  const priorMonday = addDays(monday, -7);
  const currencies = new Set();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (!fund.currency || fund.currency === "USD" || fund.currency === "CHF" || fund.ticker === "ABBA") continue;
      currencies.add(fund.currency);
    }
  }
  const dates = [...weekdays(monday), ...weekdays(priorMonday)];
  const usdRate = currencies.size
    ? await loadUsdRates(dates, [...currencies], { cachePath: path.join(dir, "fx-usd.json") })
    : () => 1;
  return buildAltcoinBoard(docs, { now, usdRate, logos });
}
