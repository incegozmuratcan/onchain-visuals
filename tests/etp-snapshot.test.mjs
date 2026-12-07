import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse21SharesList, parseBitwiseIndex, parseBitwiseProduct, parseDate, parseMoney, parseVaneckNavSheet, parseVaneckUnitsSheet } from "../scripts/etp/parse.mjs";
import { applyObservations, docJson, flagsFor, mergeFund, saveObservations } from "../scripts/etp/store.mjs";
import { dailyFlow, formatAmount, loadUsdRates, mondayOf, summarizeWeek } from "../scripts/etp/flows.mjs";
import { selectHistoryPoints, vaneckUnitsUrls } from "../scripts/etp/sources.mjs";
import { readXlsx } from "../scripts/etp/xlsx.mjs";

test("parseMoney and parseDate keep source units", () => {
  assert.equal(parseMoney("$511,429,841.25"), 511429841.25);
  assert.equal(parseMoney("$0.21 M"), 210000);
  assert.equal(parseMoney("13,280,000"), 13280000);
  assert.equal(parseMoney("27.101"), 27.101);
  assert.equal(parseMoney("CHF"), null);
  assert.equal(parseDate("04/12/2026"), "2026-12-04");
  assert.equal(parseDate("07-12-2026"), "2026-12-07");
  assert.equal(parseDate("2026-12-07"), "2026-12-07");
  assert.equal(parseDate("31/02/2026"), null);
});

test("21Shares list reads ticker, ISIN, and CHF on ABBA", () => {
  const html = `
    <div class="products-item w-dyn-item">
      <div fs-cmsfilter-field="ticker">ABBA</div>
      <div fs-cmsfilter-field="product-desc">21shares Bitcoin Ethereum Core ETP</div>
      <div fs-cmssort-field="isin">CH0496484640</div>
      <div data-overview="true" class="flex-horizontal"><div class="text-s font-weight-500">CHF</div><div fs-cmssort-type="number" fs-cmssort-field="nav">15.93</div>
    </div>
    <div class="products-item w-dyn-item">
      <div fs-cmsfilter-field="ticker">ABTC</div>
      <div fs-cmsfilter-field="product-desc">21shares Bitcoin ETP</div>
      <div fs-cmssort-field="isin">CH0454664001</div>
      <div data-overview="true" class="flex-horizontal"><div class="text-s font-weight-500">$</div><div fs-cmssort-type="number" fs-cmssort-field="nav">16.76</div>
    </div>`;
  const rows = parse21SharesList(html);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    ticker: "ABBA",
    name: "21shares Bitcoin Ethereum Core ETP",
    isin: "CH0496484640",
    currency: "CHF",
  });
  assert.equal(rows[1].currency, "USD");
});

test("Bitwise index ignores the sitemap-only gap and the trading file", () => {
  const html = `
    <a href="/products/bitwise-physical-bitcoin-etp/">BTCE</a>
    <a href="/products/bitwise-canton-etp/">BWCC</a>
    <a href="/products/bitwise_trading_information.xlsx">x</a>
    <a href="/de/products/bitwise-physical-bitcoin-etp/">de</a>`;
  assert.deepEqual(parseBitwiseIndex(html), [
    "/products/bitwise-canton-etp/",
    "/products/bitwise-physical-bitcoin-etp/",
  ]);
});

test("Bitwise product page keeps native USD figures and the source date", () => {
  const html = `
    <p class="hero-ticker__title" data-initial="B">BTCE</p>
    <h1 class="hero-ticker__subtitle">Bitwise <span class="d-block">Physical&nbsp;Bitcoin ETP</span></h1>
    <span class="hero__tile-name">ISIN</span><span class="hero__tile-value"><span data-clipboard="DE000A27Z304">DE000A27Z304</span></span>
    <span class="hero__tile-name">NAV</span><span class="hero__tile-value"><span>$41.94</span></span>
    <span class="hero__tile-name">Total AUM</span><span class="hero__tile-value"><span>$511.43 M</span></span>
    <span class="hero__date">Data as of <time>07-12-2026</time></span>
    <span>Shares outstanding</span><span class="font-mono"> 12,194,832</span>
    <span>AUM</span><span class="font-mono">$511,429,841.25</span>
    <span>Inception Date</span><span>2020-06-08</span>
    <span>Price Reference Currency</span><span>USD</span>`;
  const parsed = parseBitwiseProduct(html);
  assert.equal(parsed.ticker, "BTCE");
  assert.equal(parsed.name, "Bitwise Physical Bitcoin ETP");
  assert.equal(parsed.isin, "DE000A27Z304");
  assert.equal(parsed.currency, "USD");
  const lighter = parseBitwiseProduct(
    `<p class="hero-ticker__title">BLIT</p><h1 class="hero-ticker__subtitle">Bitwise Lighter Staking ETP</h1>
     <span class="hero__tile-name">NAV</span><span class="hero__tile-value"><span>$9.60</span></span>
     <span class="hero__date">Data as of <time>07-12-2026</time></span>
     <span>Price Reference Currency</span><span>EUR</span>`,
  );
  assert.equal(lighter.currency, "USD");
  assert.equal(lighter.nav_per_share, 9.6);
  assert.equal(parsed.nav_per_share, 41.94);
  assert.equal(parsed.units_outstanding, 12194832);
  assert.equal(parsed.aum, 511429841.25);
  assert.equal(parsed.nav_date, "2026-12-07");
  assert.equal(parsed.inception, "2020-06-08");
});

test("merge keeps a good value, fills a gap, and does not bump fetched_at", () => {
  const first = mergeFund(null, {
    issuer: "bitwise",
    ticker: "BTCE",
    name: "Bitwise Physical Bitcoin ETP",
    isin: "DE000A27Z304",
    currency: "USD",
    nav_per_share: 41.94,
    units_outstanding: 100,
    aum: 4194,
    nav_date: "2026-12-07",
    units_date: "2026-12-07",
    fetched_at: "2026-12-07T08:00:00.000Z",
  });
  const gap = mergeFund(first, {
    issuer: "bitwise",
    ticker: "BTCE",
    name: null,
    isin: null,
    currency: null,
    nav_per_share: null,
    units_outstanding: 120,
    aum: null,
    nav_date: "2026-12-07",
    units_date: null,
    fetched_at: "2026-12-07T12:00:00.000Z",
  });
  assert.equal(gap.nav_per_share, 41.94);
  assert.equal(gap.aum, 4194);
  assert.equal(gap.units_outstanding, 120);
  assert.equal(gap.name, "Bitwise Physical Bitcoin ETP");
  assert.equal(gap.fetched_at, "2026-12-07T12:00:00.000Z");
  const again = mergeFund(gap, { ...gap, fetched_at: "2026-12-07T16:00:00.000Z" });
  assert.equal(again.fetched_at, "2026-12-07T12:00:00.000Z");
  assert.equal(docJson({ nav_date: "2026-12-07", funds: [again] }), docJson({ nav_date: "2026-12-07", funds: [gap] }));
});

test("flags mark a zero print, a large flow, a date mismatch, and a new fund", () => {
  const prev = { units_outstanding: 1000, nav_per_share: 10, nav_date: "2026-12-04", units_date: "2026-12-04" };
  assert.deepEqual(
    flagsFor(
      { units_outstanding: 0, nav_per_share: 10, aum: 1, nav_date: "2026-12-05", units_date: "2026-12-05" },
      prev,
      null,
    ),
    ["flow_over_20pct_aum", "units_to_zero"],
  );
  assert.deepEqual(
    flagsFor(
      { units_outstanding: 1000, nav_per_share: 10, aum: 10000, nav_date: "2026-12-05", units_date: "2026-12-04" },
      prev,
      "2026-12-05",
    ),
    ["date_mismatch", "new_fund"],
  );
  assert.deepEqual(
    flagsFor(
      { units_outstanding: 1100, nav_per_share: 10, aum: 11000, nav_date: "2026-12-05", units_date: "2026-12-05" },
      prev,
      "2019-02-25",
    ),
    [],
  );
});

test("a second identical run does not rewrite the snapshot", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "etp-store-"));
  const observation = {
    issuer: "vaneck",
    ticker: "VBTC",
    name: "VanEck Bitcoin ETN",
    isin: "DE000A28M8D0",
    currency: "USD",
    nav_per_share: 27.101,
    units_outstanding: 13175000,
    aum: 13175000 * 27.101,
    nav_date: "2026-12-04",
    units_date: "2026-12-04",
    fetched_at: "2026-12-07T08:00:00.000Z",
  };
  const key = "vaneck\tVBTC";
  const first = await saveObservations(dir, {
    observations: [observation],
    refreshed: new Set([key]),
    firstNav: new Map([[key, "2020-11-01"]]),
  });
  assert.deepEqual(first.written, ["2026-12-04"]);
  const raw = await readFile(path.join(dir, "2026-12-04.json"), "utf8");
  const second = await saveObservations(dir, {
    observations: [{ ...observation, fetched_at: "2026-12-07T19:00:00.000Z", nav_per_share: null }],
    refreshed: new Set([key]),
    firstNav: new Map([[key, "2020-11-01"]]),
  });
  assert.deepEqual(second.written, []);
  assert.equal(await readFile(path.join(dir, "2026-12-04.json"), "utf8"), raw);
});

test("VanEck flow below 1000 times NAV is zero, and the week is one USD total", () => {
  assert.equal(dailyFlow({ units_outstanding: 10000 }, { issuer: "vaneck", units_outstanding: 10500, nav_per_share: 20 }), 0);
  assert.equal(dailyFlow({ units_outstanding: 10000 }, { issuer: "vaneck", units_outstanding: 11000, nav_per_share: 20 }), 20000);
  assert.equal(dailyFlow({ units_outstanding: 100 }, { issuer: "bitwise", units_outstanding: 150, nav_per_share: 2 }), 100);
  const docs = new Map([
    ["2026-11-27", { nav_date: "2026-11-27", funds: [
      fund("21shares", "ABBA", "CHF", "2026-11-27", 100, 10),
    ] }],
    ["2026-12-03", { nav_date: "2026-12-03", funds: [
      fund("21shares", "ABBA", "CHF", "2026-12-03", 100, 10),
      fund("vaneck", "VBTC", "USD", "2026-12-03", 10000, 20),
    ] }],
    ["2026-12-04", { nav_date: "2026-12-04", funds: [
      fund("21shares", "ABBA", "CHF", "2026-12-04", 110, 10),
      fund("vaneck", "VBTC", "USD", "2026-12-04", 10500, 20),
    ] }],
  ]);
  assert.equal(mondayOf("2026-12-04"), "2026-11-30");
  const summary = summarizeWeek(docs, "2026-11-30", { usdRate: (currency) => (currency === "CHF" ? 1.2 : null) });
  const abba = summary.rows.find((row) => row.issuer === "21shares");
  assert.equal(abba.currency, "USD");
  assert.equal(abba.flow, 120);
  const vbtc = summary.rows.find((row) => row.issuer === "vaneck");
  assert.equal(vbtc.flow, 0);
  assert.equal(formatAmount(-1234.5), "-1,234.50");
  assert.ok(summary.warnings.some((line) => line.includes("21shares ABBA 2026-11-30: missing NAV")));
  assert.ok(summary.warnings.some((line) => line.includes("vaneck VBTC 2026-12-03: missing prior-day baseline")));
  assert.ok(summary.warnings.some((line) => line.includes("vaneck VBTC 2026-12-03: missing units") ) === false);
});

test("a weekend row without units still uses the last units print", () => {
  const blank = fund("vaneck", "VETH", "USD", "2026-11-28", 1000, 10);
  blank.units_outstanding = null;
  blank.aum = null;
  const docs = new Map([
    ["2026-11-27", { nav_date: "2026-11-27", funds: [fund("vaneck", "VETH", "USD", "2026-11-27", 1000, 10)] }],
    ["2026-11-28", { nav_date: "2026-11-28", funds: [blank] }],
    ["2026-11-30", { nav_date: "2026-11-30", funds: [fund("vaneck", "VETH", "USD", "2026-11-30", 2500, 10)] }],
  ]);
  const summary = summarizeWeek(docs, "2026-11-30");
  assert.equal(summary.rows[0].flow, 15000);
  assert.equal(summary.warnings.some((line) => line.includes("missing prior-day baseline")), false);
});

test("backfill-from keeps every source date on or after that day", () => {
  const points = ["2026-11-20", "2026-11-27", "2026-11-30", "2026-12-04"].reverse().map((date) => ({ date }));
  assert.deepEqual(
    selectHistoryPoints(points, { keep: 5, from: "2026-11-24", savedDates: ["2026-12-04"] }).map((point) => point.date),
    ["2026-12-04", "2026-11-30", "2026-11-27"],
  );
});

test("Frankfurter rates are cached and reused", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "etp-fx-"));
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: true, async json() { return { date: "2026-12-04", rates: { USD: 1.2 } }; } };
  };
  const cachePath = path.join(dir, "fx-usd.json");
  const first = await loadUsdRates(["2026-12-04"], ["CHF"], { cachePath, fetchImpl });
  assert.equal(first("CHF", "2026-12-04"), 1.2);
  assert.match(calls[0], /frankfurter\.app\/2026-12-04\?from=CHF&to=USD/);
  const second = await loadUsdRates(["2026-12-04"], ["CHF"], { cachePath, fetchImpl });
  assert.equal(second("CHF", "2026-12-04"), 1.2);
  assert.equal(calls.length, 1);
});

test("VanEck units use the investments path and the digital-assets path", () => {
  const urls = vaneckUnitsUrls("avalanche");
  assert.match(urls[0], /\/investments\/avalanche-etp\/downloads\/coin-entitlement-history\/$/);
  assert.match(urls[1], /\/etf\/digital-assets\/investments\/avalanche-etp\/downloads\/coin-entitlement-history\/$/);
});

test("a gap longer than five NAV days is filled back to the oldest save", () => {
  const points = Array.from({ length: 12 }, (_, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, "0")}`,
  })).reverse();
  assert.deepEqual(
    selectHistoryPoints(points, { keep: 5 }).map((point) => point.date),
    ["2026-12-12", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08"],
  );
  const selected = selectHistoryPoints(points, {
    keep: 5,
    savedDates: ["2026-12-01", "2026-12-12"],
  }).map((point) => point.date);
  assert.deepEqual(selected[0], "2026-12-12");
  assert.deepEqual(selected.at(-1), "2026-12-02");
  assert.equal(selected.includes("2026-12-01"), false);
  assert.equal(selected.includes("2026-11-30"), false);
});

test("VanEck workbook rows use dd/mm/yyyy and one units figure per date", () => {
  const nav = parseVaneckNavSheet([
    { A: "VanEck Bitcoin ETN - VBTC" },
    { A: "Date", B: "NAV", C: "Change", D: "% Change" },
    { A: "04/12/2026", B: "27.101" },
    { A: "03/12/2026", B: "27.750" },
  ]);
  assert.equal(nav.ticker, "VBTC");
  assert.equal(nav.points[0].date, "2026-12-04");
  assert.equal(nav.points[0].nav, 27.101);
  const units = parseVaneckUnitsSheet([
    { A: "Coin Entitlement History" },
    { A: "Date", B: "Ticker", C: "Shares", D: "ETP Shares Outstanding", E: "Coin Entitlement" },
    { A: "07/12/2026", B: "ADA", D: "299,000" },
    { A: "07/12/2026", B: "ETH", D: "299,000" },
    { A: "04/12/2026", B: "ADA", D: "300,000" },
    { A: "04/12/2026", B: "ETH", D: "301,000" },
  ]);
  assert.equal(units.get("2026-12-07"), 299000);
  assert.equal(units.has("2026-12-04"), false);
});

test("xlsx reader reads a shared-string sheet", () => {
  const shared = `<?xml version="1.0"?><x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:si><x:t>Date</x:t></x:si><x:si><x:t>NAV</x:t></x:si><x:si><x:t>04/12/2026</x:t></x:si><x:si><x:t>1.5</x:t></x:si></x:sst>`;
  const sheet = `<?xml version="1.0"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row><x:row r="2"><x:c r="A2" t="s"><x:v>2</x:v></x:c><x:c r="B2" t="s"><x:v>3</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
  const workbook = `<?xml version="1.0"?><x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheets><x:sheet name="VBTC" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`;
  const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  const buf = storedZip([
    ["xl/sharedStrings.xml", shared],
    ["xl/worksheets/sheet1.xml", sheet],
    ["xl/workbook.xml", workbook],
    ["xl/_rels/workbook.xml.rels", rels],
  ]);
  const read = readXlsx(buf);
  assert.equal(read.sheetName, "VBTC");
  assert.equal(read.rows[1].A, "04/12/2026");
  assert.equal(read.rows[1].B, "1.5");
});

test("snapshot workflow commits data and does not post", async () => {
  const snapshot = await readFile(new URL("../.github/workflows/etp-snapshot.yml", import.meta.url), "utf8");
  const probe = await readFile(new URL("../.github/workflows/etp-access-probe.yml", import.meta.url), "utf8");
  assert.match(snapshot, /cron: "0 4 \* \* 1-6"/);
  assert.match(snapshot, /cron: "0 8 \* \* 1-6"/);
  assert.match(snapshot, /cron: "0 16 \* \* 1-5"/);
  assert.match(snapshot, /cron: "0 20 \* \* 1-5"/);
  assert.match(snapshot, /workflow_dispatch:/);
  assert.match(snapshot, /contents: write/);
  assert.match(snapshot, /data\/etp/);
  assert.doesNotMatch(snapshot, /X_CONSUMER|publish-btc|api\.twitter/);
  assert.match(probe, /workflow_dispatch:/);
  assert.doesNotMatch(probe, /schedule:/);
  assert.match(probe, /scripts\/etp\/probe\.mjs/);
});

function fund(issuer, ticker, currency, navDate, units, nav) {
  return {
    issuer,
    ticker,
    currency,
    nav_date: navDate,
    units_date: navDate,
    units_outstanding: units,
    nav_per_share: nav,
    aum: units * nav,
    flags: [],
  };
}

function storedZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBuf = Buffer.from(name);
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

test("applyObservations leaves an unfetched issuer untouched", () => {
  const docs = new Map([
    ["2026-12-04", { nav_date: "2026-12-04", funds: [fund("bitwise", "BTCE", "USD", "2026-12-04", 10, 2)] }],
  ]);
  docs.get("2026-12-04").funds[0].flags = ["new_fund"];
  applyObservations({
    docs,
    observations: [],
    refreshed: new Set(),
    firstNav: new Map(),
  });
  assert.deepEqual(docs.get("2026-12-04").funds[0].flags, ["new_fund"]);
});
