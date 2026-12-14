/**
 * Weekly European altcoin ETP board.
 * Flow is the existing daily formula in scripts/etp/flows.mjs:
 *   flow = (units_t − units_{t−1}) × NAV_t
 *   VanEck |flow| below 1,000×NAV is 0.
 * CHF ABBA is excluded. Bitcoin and Ethereum products are excluded.
 * Baskets and indexes are not a single altcoin. Missing numbers are not
 * filled with zero. A week with no snapshot file, or a non-USD fund that
 * has no ECB rate, throws so the card is not drawn.
 */
import path from "node:path";
import { loadDocs } from "./store.mjs";
import { addDays, loadUsdRates, mondayOf, summarizeWeek, weekdays } from "./flows.mjs";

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

export function classifyFund(fund) {
  const ticker = String(fund?.ticker || "");
  const name = String(fund?.name || "");
  const currency = String(fund?.currency || "USD");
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

function issuerGaps(docs, monday) {
  const days = weekdays(monday);
  const byIssuer = new Map();
  for (const day of days) {
    const doc = docs.get(day);
    if (!doc) continue;
    const seen = new Set();
    for (const fund of doc.funds || []) {
      const asset = classifyFund(fund);
      if (asset.exclude) continue;
      seen.add(fund.issuer);
    }
    for (const issuer of seen) {
      if (!byIssuer.has(issuer)) byIssuer.set(issuer, new Set());
      byIssuer.get(issuer).add(day);
    }
  }
  const gaps = [];
  for (const [issuer, present] of byIssuer) {
    for (const day of days) {
      if (!present.has(day)) gaps.push(`${issuer} ${day}`);
    }
  }
  return gaps;
}

function fundIndex(docs) {
  const map = new Map();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      map.set(`${fund.issuer}\t${fund.ticker}`, fund);
    }
  }
  return map;
}

function classifyRow(row, index) {
  const saved = index.get(`${row.issuer}\t${row.ticker}`);
  return classifyFund({ ...(saved || {}), ...row, name: saved?.name || row.name || "" });
}

function flowsByAsset(summary, index) {
  const totals = new Map();
  const issuers = new Map();
  const unclassified = [];
  for (const row of summary.fundFlows) {
    const asset = classifyRow(row, index);
    if (asset.exclude) {
      if (asset.reason === "unclassified" && finite(row.flow) && row.flow !== 0) {
        unclassified.push(`${row.issuer} ${row.ticker}`);
      }
      continue;
    }
    if (!finite(row.flow)) continue;
    totals.set(asset.id, (totals.get(asset.id) || 0) + row.flow);
    if (!issuers.has(asset.id)) issuers.set(asset.id, new Set());
    issuers.get(asset.id).add(row.issuer);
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

function assertRates(summary) {
  const blocked = (summary.warnings || []).filter(
    (warning) => warning.includes("missing USD rate") && !warning.includes("ABBA"),
  );
  if (blocked.length) {
    throw new Error(`Altcoin ETP week ${summary.monday} is missing a USD rate (${blocked[0]}).`);
  }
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
    .sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow) || a.name.localeCompare(b.name))
    .slice(0, 10);
  const maxAbs = Math.max(...ranked.map((row) => Math.abs(row.flow)), 0);
  let inflows = 0;
  let outflows = 0;
  for (const row of ranked) {
    if (row.flow > 0) inflows += row.flow;
    else outflows += row.flow;
  }
  const topIn = ranked.filter((row) => row.flow > 0).sort((a, b) => b.flow - a.flow)[0]?.id || null;
  const topOut = ranked.filter((row) => row.flow < 0).sort((a, b) => a.flow - b.flow)[0]?.id || null;
  return {
    rows: ranked.map((row) => ({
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

function coinSharesNote(docs, monday, summary, index) {
  const days = new Set(weekdays(monday));
  let aum = false;
  const dates = new Set();
  for (const doc of docs.values()) {
    for (const fund of doc.funds || []) {
      if (fund.issuer !== "coinshares") continue;
      const asset = classifyFund(fund);
      if (asset.exclude) continue;
      if (days.has(fund.nav_date) && finite(fund.aum)) {
        aum = true;
        dates.add(fund.nav_date);
      }
    }
  }
  if (!aum) return false;
  const flowed = summary.fundFlows.some((row) => {
    if (row.issuer !== "coinshares" || !finite(row.flow) || row.flow === 0) return false;
    return !classifyRow(row, index).exclude;
  });
  return !flowed || dates.size < 2;
}

export function buildAltcoinBoard(docs, { now = new Date(), usdRate = () => 1, logos = () => ({}) } = {}) {
  if (!docs || !docs.size) throw new Error("Altcoin ETP card has no snapshots.");
  const monday = latestCompletedWeek(now);
  const friday = addDays(monday, 4);
  const missing = weekdayFilesMissing(docs, monday);
  if (missing.length) {
    throw new Error(`Altcoin ETP week ${monday} is missing ${missing.join(", ")}.`);
  }
  const summary = summarizeWeek(docs, monday, { usdRate });
  assertRates(summary);
  const index = fundIndex(docs);
  const flows = flowsByAsset(summary, index);
  const aums = aumByAsset(docs, monday, usdRate);
  const board = topBoard(flows, aums);
  if (!board.rows.length) throw new Error(`Altcoin ETP week ${monday} has no altcoin flows.`);

  const priorMonday = addDays(monday, -7);
  const priorMissing = weekdayFilesMissing(docs, priorMonday);
  const priorGaps = priorMissing.length ? priorMissing : issuerGaps(docs, priorMonday);
  let prior = null;
  if (!priorGaps.length) {
    const priorSummary = summarizeWeek(docs, priorMonday, { usdRate });
    assertRates(priorSummary);
    const priorBoard = topBoard(flowsByAsset(priorSummary, index), aumByAsset(docs, priorMonday, usdRate));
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
    rows,
    coinSharesNote: coinSharesNote(docs, monday, summary, index),
    warnings: [...(summary.warnings || []), ...flows.unclassified.map((item) => `unclassified ${item}`)],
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
