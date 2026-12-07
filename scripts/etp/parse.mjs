/**
 * Parsers for the European ETP snapshot. Amounts stay in the source currency.
 */

const NAMED_CURRENCY = {
  $: "USD",
  USD: "USD",
  US$: "USD",
  CHF: "CHF",
  "€": "EUR",
  EUR: "EUR",
  "£": "GBP",
  GBP: "GBP",
};

export function decodeHtml(value) {
  return String(value ?? "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

export function currencyCode(value) {
  const raw = decodeHtml(value).replace(/\s+/g, "");
  if (!raw) return null;
  return NAMED_CURRENCY[raw] || NAMED_CURRENCY[raw.toUpperCase()] || null;
}

/**
 * Parse a money or share count. Thousands separators are commas. A trailing
 * M or B multiplies. Returns null when the cell is blank.
 */
export function parseMoney(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let text = decodeHtml(value);
  if (!text || text === "-" || text === "—") return null;
  let mult = 1;
  if (/\b(?:billion|bn)\b/i.test(text) || /(?:^|\s)B(?:\s|$)/.test(text)) mult = 1e9;
  else if (/\b(?:million|mn)\b/i.test(text) || /(?:^|\s)M(?:\s|$)/.test(text)) mult = 1e6;
  text = text.replace(/[^0-9,.\-]/g, "");
  if (!text || text === "-" || text === "." || text === ",") return null;
  if (text.includes(",") && text.includes(".")) {
    if (text.lastIndexOf(",") > text.lastIndexOf(".")) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else {
      text = text.replace(/,/g, "");
    }
  } else if (text.includes(",")) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(text)) text = text.replace(/,/g, "");
    else if (/^-?\d+,\d{1,2}$/.test(text)) text = text.replace(",", ".");
    else text = text.replace(/,/g, "");
  }
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return n * mult;
}

export function parseDate(value) {
  const text = decodeHtml(value);
  if (!text) return null;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return isoDate(match[1], match[2], match[3]);
  match = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(text);
  if (match) return isoDate(match[3], match[2], match[1]);
  if (/^\d+(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial >= 20000 && serial <= 80000) return excelSerialToIso(serial);
  }
  return null;
}

function isoDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

function excelSerialToIso(serial) {
  const whole = Math.floor(serial);
  const epoch = Date.UTC(1899, 11, 30);
  return new Date(epoch + whole * 86400000).toISOString().slice(0, 10);
}

function capture(chunk, pattern) {
  const match = pattern.exec(chunk);
  return match ? decodeHtml(match[1]) : null;
}

export function parse21SharesList(html) {
  const items = String(html).split('class="products-item w-dyn-item"').slice(1);
  const rows = [];
  for (const chunk of items) {
    const ticker = capture(chunk, /fs-cmsfilter-field="ticker"[^>]*>([^<]+)/);
    if (!ticker) continue;
    const name = capture(chunk, /fs-cmsfilter-field="product-desc"[^>]*>([^<]+)/);
    const isin = capture(chunk, /fs-cmssort-field="isin"[^>]*>([^<]+)/);
    const symbol = capture(
      chunk,
      /data-overview="true"[^>]*class="flex-horizontal"><div class="text-s[^"]*">([^<]*)<\/div><div fs-cmssort-type="number" fs-cmssort-field="nav"/,
    );
    rows.push({
      ticker: ticker.toUpperCase(),
      name: name || null,
      isin: isin || null,
      currency: currencyCode(symbol),
    });
  }
  if (rows.length) return rows;
  const tickers = new Set();
  for (const match of String(html).matchAll(/Factsheet_([A-Z0-9]+)\.pdf/g)) tickers.add(match[1]);
  return [...tickers].sort().map((ticker) => ({ ticker, name: null, isin: null, currency: null }));
}

export function parseBitwiseIndex(html) {
  const hrefs = new Set();
  for (const match of String(html).matchAll(/href="(\/products\/bitwise-[a-z0-9-]+-etp\/?)"/g)) {
    const href = match[1].endsWith("/") ? match[1] : `${match[1]}/`;
    hrefs.add(href);
  }
  return [...hrefs].sort();
}

export function parseBitwiseProduct(html) {
  const source = String(html);
  const ticker = capture(source, /hero-ticker__title"[^>]*>([^<]+)/);
  const nameHtml = /hero-ticker__subtitle">([\s\S]*?)<\/h1>/.exec(source);
  const name = nameHtml ? decodeHtml(nameHtml[1]) : null;
  const isin =
    capture(source, /data-clipboard="([A-Z]{2}[A-Z0-9]{10})"/) ||
    capture(source, /hero__tile-name">\s*ISIN\s*<\/span>[\s\S]{0,300}?>([A-Z]{2}[A-Z0-9]{10})</);
  const navText = capture(
    source,
    /hero__tile-name">\s*NAV\s*<\/span>\s*<span class="hero__tile-value">\s*<span>([^<]+)/,
  );
  const aumExact = capture(source, /<span>\s*AUM\s*<\/span>\s*<span[^>]*>\s*([^<]+)/);
  const aumHero = capture(
    source,
    /hero__tile-name">\s*Total AUM\s*<\/span>\s*<span class="hero__tile-value">\s*<span>([^<]+)/,
  );
  const unitsText = capture(source, /<span>\s*Shares outstanding\s*<\/span>\s*<span[^>]*>\s*([^<]+)/);
  const asOf = capture(source, /Data as of\s*<time>([^<]+)<\/time>/);
  const inception = capture(source, /<span>\s*Inception Date\s*<\/span>\s*<span[^>]*>\s*([^<]+)/);
  const ccyText = capture(source, /<span>\s*Price Reference Currency\s*<\/span>\s*<span[^>]*>\s*([^<]+)/);
  const nav = parseMoney(navText);
  // The NAV figure's own symbol wins. Bitwise Lighter labels the reference
  // currency EUR while printing the NAV and AUM with $.
  const fromNav = currencyCode((navText || "").trim().slice(0, 1)) || ((navText || "").includes("$") ? "USD" : null);
  const currency = fromNav || currencyCode(ccyText);
  return {
    ticker: ticker ? ticker.toUpperCase() : null,
    name: name || null,
    isin: isin || null,
    currency,
    nav_per_share: nav,
    units_outstanding: parseMoney(unitsText),
    aum: parseMoney(aumExact) ?? parseMoney(aumHero),
    nav_date: parseDate(asOf),
    inception: parseDate(inception),
  };
}

export function parseVaneckIsin(html) {
  const labeled = /fund-details-header-section__title">\s*ISIN:\s*<\/span>\s*<span class="fund-details-header-section__value">([^<]+)/.exec(
    String(html),
  );
  if (labeled) {
    const isin = decodeHtml(labeled[1]);
    if (/^[A-Z]{2}[A-Z0-9]{10}$/.test(isin)) return isin;
  }
  const ident = /"identifier"\s*:\s*"([A-Z]{2}[A-Z0-9]{10})"/.exec(String(html));
  return ident ? ident[1] : null;
}

function headerIndex(rows) {
  for (let i = 0; i < Math.min(rows.length, 6); i += 1) {
    const map = {};
    for (const [col, value] of Object.entries(rows[i])) {
      const key = decodeHtml(value).toLowerCase();
      if (key) map[key] = col;
    }
    if (map.date && (map.nav || map["etp shares outstanding"])) return { index: i, map };
  }
  return null;
}

export function parseVaneckNavSheet(rows) {
  const title = decodeHtml(rows[0]?.A || "");
  let name = null;
  let ticker = null;
  const split = title.lastIndexOf(" - ");
  if (split >= 0) {
    name = title.slice(0, split).trim() || null;
    ticker = title.slice(split + 3).trim().toUpperCase() || null;
  } else if (title) name = title;
  const header = headerIndex(rows);
  const points = [];
  if (header?.map.date && header.map.nav) {
    for (const row of rows.slice(header.index + 1)) {
      const date = parseDate(row[header.map.date]);
      const nav = parseMoney(row[header.map.nav]);
      if (!date || !Number.isFinite(nav)) continue;
      points.push({ date, nav });
    }
  }
  points.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { name, ticker, points };
}

/**
 * One units figure per date. Basket files repeat ETP Shares Outstanding on
 * every underlying row. A date whose rows disagree is omitted.
 */
export function parseVaneckUnitsSheet(rows) {
  const header = headerIndex(rows);
  const byDate = new Map();
  if (!header?.map.date || !header.map["etp shares outstanding"]) return byDate;
  let carry = null;
  for (const row of rows.slice(header.index + 1)) {
    const explicit = parseDate(row[header.map.date]);
    if (explicit) carry = explicit;
    const date = explicit || carry;
    const units = parseMoney(row[header.map["etp shares outstanding"]]);
    if (!date || !Number.isFinite(units)) continue;
    if (!byDate.has(date)) byDate.set(date, units);
    else if (byDate.get(date) !== units) byDate.set(date, null);
  }
  for (const [date, units] of byDate) {
    if (units == null) byDate.delete(date);
  }
  return byDate;
}
