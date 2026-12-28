/**
 * WisdomTree European crypto ETP flows and AUM.
 *
 * Sources (USD millions):
 *   https://www.wisdomtree.com/-/media/us-media-files/xls/irwebsite_inflows.xlsx
 *   https://www.wisdomtree.com/-/media/us-media-files/xls/irwebsite_aum.xlsx
 *
 * Only WT-Europe single-asset products are kept. Baskets, the US BTCW fund,
 * and onchain tokens are left out. A blank daily flow cell is 0, not missing.
 */
import { BROWSER_UA } from "./sources.mjs";
import { readXlsx } from "./xlsx.mjs";

export const WISDOMTREE_INFLOWS_URL =
  "https://www.wisdomtree.com/-/media/us-media-files/xls/irwebsite_inflows.xlsx";
export const WISDOMTREE_AUM_URL =
  "https://www.wisdomtree.com/-/media/us-media-files/xls/irwebsite_aum.xlsx";

/** Tracked WT-Europe single-asset products. ETHW and LIST both count as Ethereum. */
export const WISDOMTREE_PRODUCTS = {
  "BTCW SW": { name: "WisdomTree Physical Bitcoin", asset: "btc", card: "btc-eth" },
  "ETHW SW": { name: "WisdomTree Physical Ethereum", asset: "eth", card: "btc-eth" },
  "LIST SW": { name: "WisdomTree Physical Lido Staked Ether", asset: "eth", card: "btc-eth" },
  "SOLW SW": { name: "WisdomTree Physical Solana", asset: "sol", card: "altcoin" },
  "XRPW SW": { name: "WisdomTree Physical XRP", asset: "xrp", card: "altcoin" },
  "XLMW SW": { name: "WisdomTree Physical Stellar Lumens", asset: "xlm", card: "altcoin" },
  "ADAW SW": { name: "WisdomTree Physical Cardano", asset: "ada", card: "altcoin" },
  "DOTW SW": { name: "WisdomTree Physical Polkadot", asset: "dot", card: "altcoin" },
};

export const WISDOMTREE_EXCLUDED = ["WALT SW", "BLOC SW", "WCRP SW", "MEGA SW", "BTCW", "BTC", "ETH"];

const MILLION = 1_000_000;

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isoDate(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  return null;
}

function parseMillions(value, { blankAsZero = false } = {}) {
  if (value == null || String(value).trim() === "") return blankAsZero ? 0 : null;
  const n = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

function productHeader(rows) {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || {};
    if (row.A === "Category" && row.B === "Name" && row.C === "Ticker" && row.E === "Division") {
      const dates = [];
      for (const [column, value] of Object.entries(row)) {
        const date = isoDate(value);
        if (date) dates.push({ column, date });
      }
      return { index, dates };
    }
  }
  return null;
}

/**
 * Read the Daily product block. Returns a map of ticker -> { name, division, category, values }.
 * `blankAsZero` is for the inflows sheet only.
 */
export function parseWisdomTreeSheet(rows, { blankAsZero = false } = {}) {
  const header = productHeader(rows);
  if (!header || !header.dates.length) {
    throw new Error("WisdomTree sheet has no product date header.");
  }
  const products = new Map();
  for (let index = header.index + 1; index < rows.length; index += 1) {
    const row = rows[index] || {};
    const ticker = typeof row.C === "string" ? row.C.trim() : "";
    if (!ticker) continue;
    const values = new Map();
    for (const { column, date } of header.dates) {
      const parsed = parseMillions(row[column], { blankAsZero });
      if (parsed == null) continue;
      values.set(date, parsed);
    }
    products.set(ticker, {
      ticker,
      name: typeof row.B === "string" ? row.B.trim() : ticker,
      category: typeof row.A === "string" ? row.A.trim() : "",
      division: typeof row.E === "string" ? row.E.trim() : "",
      values,
    });
  }
  return products;
}

export function isTrackedWisdomTreeProduct(product) {
  if (!product) return false;
  const spec = WISDOMTREE_PRODUCTS[product.ticker];
  if (!spec) return false;
  if (product.division && product.division !== "WT-Europe") return false;
  if (product.category && product.category !== "Cryptocurrency") return false;
  return true;
}

/**
 * Join daily flows and AUM into snapshot observations.
 * Flow blanks are 0. AUM blanks stay missing. Amounts are converted from millions to USD.
 */
export function wisdomTreeObservations(inflowRows, aumRows, { dates = null } = {}) {
  const flows = parseWisdomTreeSheet(inflowRows, { blankAsZero: true });
  const aums = parseWisdomTreeSheet(aumRows, { blankAsZero: false });
  const wanted = dates ? new Set(dates) : null;
  const observations = [];
  for (const [ticker, spec] of Object.entries(WISDOMTREE_PRODUCTS)) {
    const flowProduct = flows.get(ticker);
    const aumProduct = aums.get(ticker);
    if (!isTrackedWisdomTreeProduct(flowProduct)) continue;
    for (const date of [...flowProduct.values.keys()].sort()) {
      if (wanted && !wanted.has(date)) continue;
      const flowMillions = flowProduct.values.get(date);
      const aumMillions = aumProduct?.values.has(date) ? aumProduct.values.get(date) : null;
      if (!finite(flowMillions) && !finite(aumMillions)) continue;
      observations.push({
        issuer: "wisdomtree",
        ticker,
        name: flowProduct?.name || aumProduct?.name || spec.name,
        isin: null,
        currency: "USD",
        nav_per_share: null,
        units_outstanding: null,
        aum: finite(aumMillions) ? aumMillions * MILLION : null,
        flow: finite(flowMillions) ? flowMillions * MILLION : 0,
        nav_date: date,
        units_date: date,
        asset: spec.asset,
      });
    }
  }
  return observations;
}

async function downloadXlsx(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: {
      accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*",
      "user-agent": BROWSER_UA,
    },
    signal: AbortSignal.timeout(60000),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length < 4 || body[0] !== 0x50 || body[1] !== 0x4b) {
    throw new Error("response was not an xlsx workbook");
  }
  return body;
}

function oldestSavedDate(savedDates) {
  const dates = [];
  for (const list of savedDates.values()) {
    for (const date of list || []) {
      if (date) dates.push(date);
    }
  }
  dates.sort();
  return dates[0] || null;
}

export async function fetchWisdomTree({
  savedDates = new Map(),
  from = null,
  fetchImpl = fetch,
} = {}) {
  const empty = { observations: [], refreshed: new Set(), firstNav: new Map(), skipped: true };
  let inflowBook;
  let aumBook;
  try {
    const [inflowBuf, aumBuf] = await Promise.all([
      downloadXlsx(WISDOMTREE_INFLOWS_URL, fetchImpl),
      downloadXlsx(WISDOMTREE_AUM_URL, fetchImpl),
    ]);
    inflowBook = readXlsx(inflowBuf);
    aumBook = readXlsx(aumBuf);
  } catch (err) {
    console.log(`ETP source skipped: wisdomtree (${err.message})`);
    return empty;
  }
  let observations;
  try {
    observations = wisdomTreeObservations(inflowBook.rows, aumBook.rows);
  } catch (err) {
    console.log(`ETP source skipped: wisdomtree (${err.message})`);
    return empty;
  }
  const oldest = from || oldestSavedDate(savedDates);
  if (oldest) observations = observations.filter((row) => row.nav_date >= oldest);
  else {
    const dates = [...new Set(observations.map((row) => row.nav_date))].sort();
    const keep = new Set(dates.slice(-15));
    observations = observations.filter((row) => keep.has(row.nav_date));
  }
  if (!observations.length) {
    console.log("ETP source skipped: wisdomtree (no tracked Europe products)");
    return empty;
  }
  const refreshed = new Set();
  const firstNav = new Map();
  for (const row of observations) {
    const key = `wisdomtree\t${row.ticker}`;
    refreshed.add(key);
    const prev = firstNav.get(key);
    if (!prev || row.nav_date < prev) firstNav.set(key, row.nav_date);
  }
  console.log(`ETP source ok: wisdomtree (${refreshed.size} funds, ${observations.length} rows).`);
  return { observations, refreshed, firstNav, skipped: false };
}
