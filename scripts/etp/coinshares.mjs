/**
 * CoinShares daily ETP snapshots.
 *
 * Source: the public widget JSON
 * https://www-api.coinshares.com/api/v2/Widgets?names=ETP_PRODUCTS
 * The widget needs the public API key embedded in coinshares.com's site
 * JavaScript. This module reads that key at runtime (or from COINSHARES_API_KEY).
 * The key is not a committed secret.
 *
 * ETP_PRODUCTS publishes AUM and a price per security. It does not publish
 * units outstanding. Price per security is rounded to the cent. Units are
 *
 *   units = AUM / (coin entitlement per unit × coin reference price)
 *
 * and are never AUM divided by the rounded security price as their own step.
 *
 * Coin entitlement per unit comes from CoinShares product data
 * (ISIN_KEYSTATS_{ISIN} "coinEntitlement", the same figure as
 * ETP_ENTITLEMENT_{ISIN} on the rate date). CoinShares does not publish a
 * separate unrounded coin reference price. The printed security price is
 * round(entitlement × coin reference price, 2). When no finer coin price is
 * supplied, the reference price passed into the formula is
 * securityPrice / entitlement, so entitlement × coin price equals the printed
 * security price and the units function still multiplies. A caller that has
 * a finer coin price passes it and that value is not replaced by the rounded quote.
 *
 * Observations use the same fund shape as the other issuers. nav_date is the
 * product rate date. Nothing here posts to X.
 */
const WIDGET = "https://www-api.coinshares.com/api/v2/Widgets";
const SITE = "https://coinshares.com/";
const KEY_RE = /Widgets\?ApiKey="\)\.concat\("([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})"/;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

export function parseUsd(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/US\$|USD|\$/gi, "").replace(/,/g, "").replace(/\s+/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "—") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function coinsharesUnits({ aum, entitlementPerUnit, coinPrice }) {
  if (![aum, entitlementPerUnit, coinPrice].every((value) => typeof value === "number" && Number.isFinite(value))) {
    return null;
  }
  if (aum < 0 || entitlementPerUnit <= 0 || coinPrice <= 0) return null;
  return aum / (entitlementPerUnit * coinPrice);
}

/**
 * Coin reference price for the unit formula.
 * A supplied coinPrice wins. Otherwise the printed security price is turned
 * back into a per-coin rate via the entitlement. That rate is an input to
 * coinsharesUnits, not a divisor of AUM.
 */
export function coinsharesCoinPrice({ securityPrice, entitlementPerUnit, coinPrice = null }) {
  if (typeof coinPrice === "number" && Number.isFinite(coinPrice) && coinPrice > 0) return coinPrice;
  if (
    typeof securityPrice === "number" &&
    Number.isFinite(securityPrice) &&
    securityPrice > 0 &&
    typeof entitlementPerUnit === "number" &&
    Number.isFinite(entitlementPerUnit) &&
    entitlementPerUnit > 0
  ) {
    return securityPrice / entitlementPerUnit;
  }
  return null;
}

export function metaMap(meta) {
  const out = {};
  if (!Array.isArray(meta)) return out;
  for (const item of meta) {
    if (!item || typeof item.key !== "string") continue;
    out[item.key] = item.value;
  }
  return out;
}

export function productsFromWidget(payload) {
  const widget = Array.isArray(payload) ? payload.find((item) => item?.key === "ETP_PRODUCTS") || payload[0] : null;
  const sections = widget?.sections || [];
  const products = [];
  for (const section of sections) {
    const meta = metaMap(section?.meta);
    if (!meta.isin || !meta.ticker) continue;
    products.push({
      isin: String(meta.isin).trim(),
      ticker: String(meta.ticker).trim(),
      asset: meta.asset ? String(meta.asset).trim() : "",
      type: meta.type ? String(meta.type).trim() : "",
      topname: meta.topname ? String(meta.topname).trim() : "",
      bottomname: meta.bottomname ? String(meta.bottomname).trim() : "",
      aum: parseUsd(meta.aum),
      price: parseUsd(meta.pricepersecurity),
    });
  }
  return products;
}

export function observationFromProduct(product, stats, { fetchedAt, coinPrice = null } = {}) {
  const overview = stats?.overview || {};
  const entitlement = parseUsd(overview.coinEntitlement);
  const securityPrice = parseUsd(overview.pricePerSecurity) ?? product.price;
  const aum = parseUsd(overview.aUM) ?? product.aum;
  const rateDate = typeof overview.rateDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(overview.rateDate)
    ? overview.rateDate
    : null;
  const name = [stats?.name, product.topname, product.bottomname].find((value) => typeof value === "string" && value.trim()) || product.ticker;
  const reference = coinsharesCoinPrice({
    securityPrice,
    entitlementPerUnit: entitlement,
    coinPrice,
  });
  const units = reference == null || entitlement == null || aum == null
    ? null
    : coinsharesUnits({ aum, entitlementPerUnit: entitlement, coinPrice: reference });
  // A supplied coin price sets NAV to entitlement × that price. With only the
  // printed security price, NAV stays that printed figure so it is not a
  // float reconstruction of the rounded quote.
  const nav = coinPrice != null && entitlement != null ? entitlement * coinPrice : securityPrice;
  return {
    issuer: "coinshares",
    ticker: product.ticker,
    name: String(name).replace(/\s+/g, " ").trim(),
    isin: product.isin,
    currency: "USD",
    nav_per_share: typeof nav === "number" && Number.isFinite(nav) ? nav : null,
    units_outstanding: units,
    aum,
    nav_date: rateDate,
    units_date: units == null ? null : rateDate,
    fetched_at: fetchedAt,
    flags: units == null ? ["missing_units"] : ["coinshares_entitlement_units"],
    asset: product.asset,
    product_type: product.type,
  };
}

async function getText(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { accept: "text/html,application/javascript,*/*", "user-agent": BROWSER_UA },
    signal: AbortSignal.timeout(45000),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`CoinShares ${url} returned HTTP ${res.status}.`);
  return res.text();
}

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { accept: "application/json", "user-agent": BROWSER_UA },
    signal: AbortSignal.timeout(45000),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`CoinShares widget returned HTTP ${res.status}.`);
  return res.json();
}

/** Public key from coinshares.com JavaScript, or COINSHARES_API_KEY. Never log the key. */
export async function readCoinSharesApiKey({ fetchImpl = fetch, env = process.env } = {}) {
  const configured = typeof env.COINSHARES_API_KEY === "string" ? env.COINSHARES_API_KEY.trim() : "";
  if (/^[0-9A-Fa-f-]{36}$/.test(configured)) return configured;
  const html = await getText(SITE, fetchImpl);
  const srcs = [...html.matchAll(/src="(\/[^"]+\.js[^"]*)"/g)].map((match) => match[1]);
  for (const src of srcs) {
    let script = "";
    try {
      script = await getText(new URL(src, SITE).href, fetchImpl);
    } catch {
      continue;
    }
    const found = script.match(KEY_RE);
    if (found) return found[1];
  }
  throw new Error("CoinShares public API key was not in the site JavaScript.");
}

export function statsFromWidget(payload, isin) {
  const widget = Array.isArray(payload)
    ? payload.find((item) => item?.key === `ISIN_KEYSTATS_${isin}`)
    : null;
  if (!widget || widget.type === "ERROR") return null;
  const sections = widget.sections || [];
  const overviewSection = sections.find((section) => String(section?.key || "").endsWith("_OVERVIEW"));
  const nameSection = sections.find((section) => String(section?.key || "").endsWith("_NAN"));
  const overview = metaMap(overviewSection?.meta);
  const identity = metaMap(nameSection?.meta);
  return { overview, name: identity.name || null };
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
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

export async function fetchCoinShares({ fetchImpl = fetch, env = process.env, fetchedAt = new Date().toISOString() } = {}) {
  const empty = { observations: [], refreshed: new Set(), firstNav: new Map(), skipped: true };
  let key;
  try {
    key = await readCoinSharesApiKey({ fetchImpl, env });
  } catch (err) {
    console.log(`ETP source skipped: coinshares (${err.message})`);
    return empty;
  }
  let products;
  try {
    const payload = await getJson(`${WIDGET}?ApiKey=${encodeURIComponent(key)}&names=ETP_PRODUCTS`, fetchImpl);
    products = productsFromWidget(payload);
  } catch (err) {
    console.log(`ETP source skipped: coinshares (${err.message})`);
    return empty;
  }
  if (!products.length) {
    console.log("ETP source skipped: coinshares (product widget was empty)");
    return empty;
  }
  const loaded = await mapPool(products, 4, async (product) => {
    try {
      const payload = await getJson(
        `${WIDGET}?ApiKey=${encodeURIComponent(key)}&names=${encodeURIComponent(`ISIN_KEYSTATS_${product.isin}`)}`,
        fetchImpl,
      );
      const stats = statsFromWidget(payload, product.isin);
      const observation = observationFromProduct(product, stats, { fetchedAt });
      if (!observation.nav_date) return { ok: false, ticker: product.ticker, detail: "no rate date" };
      return { ok: true, observation };
    } catch (err) {
      return { ok: false, ticker: product.ticker, detail: err.message };
    }
  });
  const observations = [];
  const refreshed = new Set();
  const firstNav = new Map();
  const failed = [];
  for (const row of loaded) {
    if (!row?.ok) {
      failed.push(`${row?.ticker || "?"} (${row?.detail || "failed"})`);
      continue;
    }
    observations.push(row.observation);
    const fundKey = `coinshares\t${row.observation.ticker}`;
    refreshed.add(fundKey);
    firstNav.set(fundKey, row.observation.nav_date);
  }
  if (!observations.length) {
    console.log(`ETP source skipped: coinshares (no products; ${failed.length} failed)`);
    return empty;
  }
  if (failed.length) console.log(`ETP coinshares skipped ${failed.length} products: ${failed.slice(0, 8).join("; ")}`);
  console.log(`ETP source ok: coinshares (${refreshed.size} funds).`);
  return { observations, refreshed, firstNav, skipped: false };
}
