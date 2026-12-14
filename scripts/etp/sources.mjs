/**
 * Fetch 21Shares, VanEck Europe, Bitwise Europe, and CoinShares NAV snapshots.
 * CoinShares lives in coinshares.mjs. It publishes AUM and price, not units.
 * A failed issuer returns no rows. One product failing does not drop the rest.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  parse21SharesList,
  parseBitwiseIndex,
  parseBitwiseProduct,
  parseDate,
  parseVaneckIsin,
  parseVaneckNavSheet,
  parseVaneckUnitsSheet,
} from "./parse.mjs";
import { fundKey } from "./store.mjs";
import { readXlsx } from "./xlsx.mjs";

const exec = promisify(execFile);

export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const PRIMARY = "https://api.primary.21shares.com";
const SECONDARY = "https://api.secondary.21shares.com";
const SHARES_LIST = "https://www.21shares.com/en-eu/product";
const VANECK_SLUGS = [
  "bitcoin",
  "ethereum",
  "solana",
  "avalanche",
  "bnb",
  "cardano",
  "chainlink",
  "crypto-leaders",
  "hype",
  "near",
  "polkadot",
  "smart-contract-leaders",
  "sui",
  "tron",
  "uniswap",
  "xrp",
];
const BITWISE_INDEX = "https://bitwiseinvestments.eu/products/";
const HISTORY_DAYS = 5;
const BACKOFF_MS = [2000, 8000, 20000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function finite(value) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function describe(result) {
  if (!result) return "no response";
  if (result.error) return result.error.message || String(result.error);
  const code = result.body?.error;
  return code ? `HTTP ${result.status} ${code}` : `HTTP ${result.status}`;
}

async function requestJson(url) {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": BROWSER_UA },
    signal: AbortSignal.timeout(45000),
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const unavailable = res.status === 410 || body?.error === "DATA_UNAVAILABLE";
  const parsed = body && typeof body === "object";
  return {
    ok: res.ok && parsed && body.success !== false && !unavailable,
    status: res.status,
    body,
    bytes: text.length,
    unavailable,
    unparsed: res.ok && !parsed,
  };
}

async function requestText(url) {
  const res = await fetch(url, {
    headers: { accept: "text/html", "user-agent": BROWSER_UA },
    signal: AbortSignal.timeout(45000),
    redirect: "follow",
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

async function withBackoff(fn) {
  let last = null;
  for (let attempt = 0; attempt < BACKOFF_MS.length; attempt += 1) {
    try {
      const result = await fn();
      if (result?.ok) return result;
      last = result;
      const retry =
        result?.unavailable ||
        result?.unparsed ||
        result?.status === 429 ||
        result?.status >= 500 ||
        result?.status === 0;
      if (!retry) return result;
    } catch (err) {
      last = { ok: false, status: 0, error: err, unavailable: false };
    }
    if (attempt < BACKOFF_MS.length - 1) await sleep(BACKOFF_MS[attempt]);
  }
  return last;
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

function historyPoints(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  const points = [];
  for (const row of rows) {
    const date = parseDate(row?.valuation_date);
    if (!date) continue;
    points.push({
      date,
      nav: finite(row.nav_per_share),
      units: finite(row.total_units_outstanding),
      aum: finite(row.total_nav),
      currency: typeof row.fiat_denominator === "string" ? row.fiat_denominator : null,
    });
  }
  points.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return points;
}

/**
 * A first run keeps the latest `keep` observations. Once a fund has any saved
 * NAV date, also keep every later source date that is not saved yet, back to
 * that oldest save. A gap longer than `keep` is filled. History before the
 * first save is left alone. `--backfill-from` keeps every source date on or
 * after that day, including ones already saved, so a null units cell can be filled.
 */
export function selectHistoryPoints(pointsNewestFirst, { keep = HISTORY_DAYS, savedDates = [], from = null } = {}) {
  if (from) return pointsNewestFirst.filter((point) => point.date >= from);
  const saved = new Set(savedDates.filter(Boolean));
  const newest = pointsNewestFirst.slice(0, keep);
  if (!saved.size) return newest;
  const oldest = [...saved].sort()[0];
  const byDate = new Map();
  for (const point of newest) byDate.set(point.date, point);
  for (const point of pointsNewestFirst) {
    if (point.date >= oldest && !saved.has(point.date)) byDate.set(point.date, point);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function observationFromPoint(product, point, currency) {
  return {
    issuer: "21shares",
    ticker: product.ticker,
    name: product.name,
    isin: product.isin,
    currency: currency || product.currency || point.currency || null,
    nav_per_share: point.nav,
    units_outstanding: point.units,
    aum: point.aum,
    nav_date: point.date,
    units_date: point.units == null ? null : point.date,
  };
}

async function load21Ticker(base, product, { detailsOnly = false, savedDates = [], from = null } = {}) {
  try {
    let historyRes = null;
    if (!detailsOnly) {
      historyRes = await requestJson(`${base}/api/product_valuation_history/${product.ticker}`);
      if (historyRes.unavailable) return { defer: true };
    }
    const detailsRes = await requestJson(`${base}/api/product_details/${product.ticker}`);
    if (!detailsRes?.ok && !historyRes?.ok) {
      if (detailsRes?.unavailable && !detailsOnly) return { defer: true };
      return { ok: false, ticker: product.ticker, detail: describe(detailsRes) };
    }
    const details = detailsRes?.ok ? detailsRes.body?.data : null;
    const identity = {
      ticker: (details?.ticker || product.ticker).toUpperCase(),
      name: details?.product_name || product.name || null,
      isin: details?.details?.isin || product.isin || null,
      currency: details?.currency?.short_name || product.currency || null,
    };
    let points = historyRes?.ok ? historyPoints(historyRes.body) : [];
    if (!points.length && details?.valuation_date) {
      points = [
        {
          date: parseDate(details.valuation_date),
          nav: finite(details.nav_per_unit ?? details.nav_per_share),
          units: finite(details.total_units_outstanding),
          aum: finite(details.total_nav),
          currency: details?.currency?.short_name || null,
        },
      ].filter((point) => point.date);
    }
    if (!points.length) return { ok: false, ticker: product.ticker, detail: describe(historyRes) || "no valuation rows" };
    const first = parseDate(details?.inception_date) || points[points.length - 1].date;
    const recent = selectHistoryPoints(points, { savedDates, from });
    return {
      ok: true,
      defer: false,
      observations: recent.map((point) => observationFromPoint(identity, point, identity.currency || point.currency)),
      first,
      ticker: identity.ticker,
      history: Boolean(historyRes?.ok),
    };
  } catch (err) {
    return { ok: false, ticker: product.ticker, detail: err.message };
  }
}

export async function fetch21Shares({ savedDates = new Map(), from = null } = {}) {
  const empty = { observations: [], refreshed: new Set(), firstNav: new Map(), skipped: true };
  const list = await withBackoff(() => requestText(SHARES_LIST));
  if (!list?.ok) {
    console.log(`ETP source skipped: 21shares (product list ${describe(list)})`);
    return empty;
  }
  const products = parse21SharesList(list.text);
  if (!products.length) {
    console.log("ETP source skipped: 21shares (product list had no tickers)");
    return empty;
  }
  console.log(`ETP 21shares product list: ${products.length} tickers.`);

  let base = PRIMARY;
  const probe = await withBackoff(() => requestJson(`${base}/api/product_details/${products[0].ticker}`));
  if (!probe?.ok) {
    console.log(`ETP 21shares primary unavailable (${describe(probe)}). Trying secondary.`);
    base = SECONDARY;
    const second = await withBackoff(() => requestJson(`${base}/api/product_details/${products[0].ticker}`));
    if (!second?.ok) {
      console.log(`ETP source skipped: 21shares (primary and secondary unavailable, ${describe(second)})`);
      return empty;
    }
    console.log("ETP 21shares using secondary after primary DATA_UNAVAILABLE.");
  } else {
    console.log("ETP 21shares using primary.");
  }

  // History responses are about 1MB. A burst of them comes back as HTTP 410
  // DATA_UNAVAILABLE, the same body as an outage. One at a time, then a pause
  // and a second pass, stays under that limit. Details still cover a ticker
  // whose history stays unavailable.
  const loaded = [];
  const deferred = [];
  const savedFor = (product) => savedDates.get(fundKey({ issuer: "21shares", ticker: product.ticker.toUpperCase() })) || [];
  const tickerOpts = (product) => ({ savedDates: savedFor(product), from });
  for (const product of products) {
    const row = await load21Ticker(base, product, tickerOpts(product));
    if (row.defer) deferred.push(product);
    else loaded.push(row);
    await sleep(150);
  }
  if (deferred.length) {
    console.log(`ETP 21shares history unavailable for ${deferred.length} tickers. Pausing 20s, then retrying.`);
    await sleep(20000);
    for (const product of deferred) {
      let row = await load21Ticker(base, product, tickerOpts(product));
      if (row.defer && base === PRIMARY) row = await load21Ticker(SECONDARY, product, tickerOpts(product));
      loaded.push(row.defer ? await load21Ticker(base, product, { ...tickerOpts(product), detailsOnly: true }) : row);
      await sleep(300);
    }
  }

  const observations = [];
  const refreshed = new Set();
  const firstNav = new Map();
  const failed = [];
  for (const row of loaded) {
    if (!row?.ok) {
      failed.push(`${row?.ticker || "?"} (${row?.detail || "failed"})`);
      continue;
    }
    observations.push(...row.observations);
    const key = fundKey({ issuer: "21shares", ticker: row.ticker });
    refreshed.add(key);
    firstNav.set(key, row.first);
  }
  if (!observations.length) {
    console.log(`ETP source skipped: 21shares (no valuations; ${failed.length} tickers failed)`);
    return empty;
  }
  if (failed.length) {
    console.log(`ETP 21shares skipped ${failed.length} tickers: ${failed.slice(0, 8).join("; ")}`);
  }
  const withHistory = loaded.filter((row) => row?.history).length;
  console.log(`ETP source ok: 21shares (${refreshed.size} funds, ${observations.length} rows, ${withHistory} with history).`);
  return { observations, refreshed, firstNav, skipped: false };
}

function isXlsx(result) {
  if (result.status !== 200) return false;
  const type = (result.type || "").toLowerCase();
  if (type.includes("spreadsheet") || type.includes("application/zip")) return true;
  return result.body?.length > 4 && result.body[0] === 0x50 && result.body[1] === 0x4b;
}

async function curlBytes(url, jar) {
  const out = path.join(path.dirname(jar), `body-${Date.now()}-${Math.random().toString(16).slice(2)}.bin`);
  try {
    const { stdout } = await exec(
      "curl",
      [
        "-sS",
        "-L",
        "--max-redirs",
        "8",
        "--max-time",
        "45",
        "-A",
        BROWSER_UA,
        "-c",
        jar,
        "-b",
        jar,
        "-o",
        out,
        "-w",
        "%{http_code}\t%{content_type}\t%{size_download}",
        url,
      ],
      { maxBuffer: 1024 * 1024 },
    );
    const [status, type, size] = stdout.trim().split("\t");
    const body = await readFile(out);
    return { status: Number(status), type, size: Number(size), body };
  } finally {
    await rm(out, { force: true });
  }
}

export function vaneckUnitsUrls(slug) {
  return [
    `https://www.vaneck.com/de/en/investments/${slug}-etp/downloads/coin-entitlement-history/`,
    `https://www.vaneck.com/de/en/etf/digital-assets/investments/${slug}-etp/downloads/coin-entitlement-history/`,
  ];
}

async function fetchVaneckUnits(slug, jar) {
  let last = null;
  for (const url of vaneckUnitsUrls(slug)) {
    const file = await curlBytes(url, jar);
    last = file;
    if (isXlsx(file)) return file;
  }
  return last;
}

export async function fetchVaneck({ savedDates = new Map(), from = null } = {}) {
  const empty = { observations: [], refreshed: new Set(), firstNav: new Map(), skipped: true };
  const jarDir = await mkdtemp(path.join(tmpdir(), "etp-vaneck-"));
  const jar = path.join(jarDir, "cookies.txt");
  await writeFile(jar, "");
  const observations = [];
  const refreshed = new Set();
  const firstNav = new Map();
  let live = 0;
  let failed = 0;
  try {
    for (const slug of VANECK_SLUGS) {
      const navUrl = `https://www.vaneck.com/de/en/etf/digital-assets/investments/${slug}-etp/downloads/fundhistoprices/`;
      let navFile;
      try {
        navFile = await curlBytes(navUrl, jar);
      } catch (err) {
        failed += 1;
        console.log(`ETP vaneck ${slug}-etp skipped (${err.message}).`);
        continue;
      }
      if (!isXlsx(navFile)) {
        console.log(`ETP vaneck ${slug}-etp not live (HTTP ${navFile.status}, ${navFile.type || "no content-type"}).`);
        continue;
      }
      live += 1;
      let parsed;
      try {
        parsed = parseVaneckNavSheet(readXlsx(navFile.body).rows);
      } catch (err) {
        failed += 1;
        console.log(`ETP vaneck ${slug}-etp skipped (NAV workbook: ${err.message}).`);
        continue;
      }
      if (!parsed.ticker || !parsed.points.length) {
        failed += 1;
        console.log(`ETP vaneck ${slug}-etp skipped (NAV workbook had no rows).`);
        continue;
      }
      let unitsByDate = new Map();
      try {
        const unitsFile = await fetchVaneckUnits(slug, jar);
        if (unitsFile && isXlsx(unitsFile)) unitsByDate = parseVaneckUnitsSheet(readXlsx(unitsFile.body).rows);
        else console.log(`ETP vaneck ${parsed.ticker}: no units workbook (HTTP ${unitsFile?.status ?? "none"}).`);
      } catch (err) {
        console.log(`ETP vaneck ${parsed.ticker}: units workbook skipped (${err.message}).`);
      }
      if (!unitsByDate.size) console.log(`ETP vaneck ${parsed.ticker}: units workbook had no ETP Shares Outstanding rows.`);
      let isin = null;
      try {
        const info = await curlBytes(`https://www.vaneck.com/de/en/investments/${slug}-etp/`, jar);
        if (info.status === 200) isin = parseVaneckIsin(info.body.toString("utf8"));
      } catch {
        isin = null;
      }
      const key = fundKey({ issuer: "vaneck", ticker: parsed.ticker });
      const recent = selectHistoryPoints(parsed.points, { savedDates: savedDates.get(key) || [], from });
      const latestNav = parsed.points[0]?.date || null;
      const latestUnits = [...unitsByDate.keys()].sort().at(-1) || null;
      if (latestUnits && latestNav && latestUnits !== latestNav) {
        console.log(`ETP vaneck ${parsed.ticker}: units ${latestUnits} have no NAV yet (latest NAV ${latestNav}).`);
      }
      refreshed.add(key);
      firstNav.set(key, parsed.points[parsed.points.length - 1].date);
      for (const point of recent) {
        const units = unitsByDate.has(point.date) ? unitsByDate.get(point.date) : null;
        observations.push({
          issuer: "vaneck",
          ticker: parsed.ticker,
          name: parsed.name,
          isin,
          currency: "USD",
          nav_per_share: point.nav,
          units_outstanding: units,
          aum: units == null ? null : units * point.nav,
          nav_date: point.date,
          units_date: units == null ? null : point.date,
        });
      }
    }
  } finally {
    await rm(jarDir, { recursive: true, force: true });
  }
  if (!live || !observations.length) {
    console.log(`ETP source skipped: vaneck (${live} live workbooks, ${failed} failures).`);
    return empty;
  }
  console.log(`ETP source ok: vaneck (${refreshed.size} funds, ${observations.length} rows, ${failed} failures).`);
  return { observations, refreshed, firstNav, skipped: false };
}

export async function fetchBitwise() {
  const empty = { observations: [], refreshed: new Set(), firstNav: new Map(), skipped: true };
  const index = await withBackoff(() => requestText(BITWISE_INDEX));
  if (!index?.ok) {
    console.log(`ETP source skipped: bitwise (product list ${describe(index)})`);
    return empty;
  }
  const hrefs = parseBitwiseIndex(index.text);
  if (!hrefs.length) {
    console.log("ETP source skipped: bitwise (product list had no ETP links)");
    return empty;
  }
  console.log(`ETP bitwise product list: ${hrefs.length} products.`);
  const loaded = await mapPool(hrefs, 4, async (href) => {
    const page = await withBackoff(() => requestText(`https://bitwiseinvestments.eu${href}`));
    if (!page?.ok) return { ok: false, href, detail: describe(page) };
    const parsed = parseBitwiseProduct(page.text);
    if (!parsed.ticker || !parsed.nav_date || !Number.isFinite(parsed.nav_per_share)) {
      return { ok: false, href, detail: "missing NAV or NAV date" };
    }
    return { ok: true, parsed };
  });
  const observations = [];
  const refreshed = new Set();
  const firstNav = new Map();
  const failed = [];
  for (const row of loaded) {
    if (!row?.ok) {
      failed.push(`${row?.href || "?"} (${row?.detail || "failed"})`);
      continue;
    }
    const parsed = row.parsed;
    const key = fundKey({ issuer: "bitwise", ticker: parsed.ticker });
    refreshed.add(key);
    if (parsed.inception) firstNav.set(key, parsed.inception);
    observations.push({
      issuer: "bitwise",
      ticker: parsed.ticker,
      name: parsed.name,
      isin: parsed.isin,
      currency: parsed.currency || "USD",
      nav_per_share: parsed.nav_per_share,
      units_outstanding: parsed.units_outstanding,
      aum: parsed.aum,
      nav_date: parsed.nav_date,
      units_date: parsed.units_outstanding == null ? null : parsed.nav_date,
    });
  }
  if (!observations.length) {
    console.log(`ETP source skipped: bitwise (no products; ${failed.length} failed)`);
    return empty;
  }
  if (failed.length) console.log(`ETP bitwise skipped ${failed.length} products: ${failed.slice(0, 8).join("; ")}`);
  console.log(`ETP source ok: bitwise (${refreshed.size} funds).`);
  return { observations, refreshed, firstNav, skipped: false };
}
