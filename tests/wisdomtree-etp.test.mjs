import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  isTrackedWisdomTreeProduct,
  parseWisdomTreeSheet,
  wisdomTreeObservations,
  WISDOMTREE_PRODUCTS,
} from "../scripts/etp/wisdomtree.mjs";
import { classifyFund, buildAltcoinBoard, altcoinIssuers } from "../scripts/etp/altcoin.mjs";
import { buildEuBtcEthBoard, wisdomTreeBtcEthReady } from "../scripts/etp/btcEthWeekly.mjs";
import { dailyFlow } from "../scripts/etp/flows.mjs";

function headerRow() {
  return {
    A: "Category",
    B: "Name",
    C: "Ticker",
    D: "TER",
    E: "Division",
    F: "2026-12-07",
    G: "2026-12-08",
    H: "2026-12-09",
    I: "2026-12-10",
    J: "2026-12-11",
  };
}

function product(ticker, name, division, flows) {
  return {
    A: "Cryptocurrency",
    B: name,
    C: ticker,
    D: "0.005",
    E: division,
    F: flows[0],
    G: flows[1],
    H: flows[2],
    I: flows[3],
    J: flows[4],
  };
}

const INFLOW_ROWS = [
  headerRow(),
  product("BTCW SW", "WisdomTree Physical Bitcoin", "WT-Europe", ["1.5", null, "-0.25", "0", "2"]),
  product("ETHW SW", "WisdomTree Physical Ethereum", "WT-Europe", [null, "0.4", null, null, "0.1"]),
  product("LIST SW", "WisdomTree Physical Lido Staked Ether", "WT-Europe", ["0", null, null, "-1.2", null]),
  product("SOLW SW", "WisdomTree Physical Solana", "WT-Europe", ["0.2", null, null, null, "0.3"]),
  product("XRPW SW", "WisdomTree Physical XRP", "WT-Europe", [null, null, "0.5", null, null]),
  product("XLMW SW", "WisdomTree Physical Stellar Lumens", "WT-Europe", [null, null, null, null, null]),
  product("ADAW SW", "WisdomTree Physical Cardano", "WT-Europe", ["0.01", null, null, null, null]),
  product("DOTW SW", "WisdomTree Physical Polkadot", "WT-Europe", [null, "0.02", null, null, null]),
  product("WALT SW", "WisdomTree Physical Crypto Altcoins", "WT-Europe", ["9", "9", "9", "9", "9"]),
  product("BLOC SW", "WisdomTree Physical Crypto Mega Cap", "WT-Europe", ["8", "8", "8", "8", "8"]),
  product("WCRP SW", "WisdomTree Physical CoinDesk 20", "WT-Europe", ["7", "7", "7", "7", "7"]),
  product("MEGA SW", "WisdomTree Physical Crypto Mega Cap Equal Weight", "WT-Europe", ["6", "6", "6", "6", "6"]),
  product("BTCW", "WisdomTree Bitcoin Fund", "WT-US", ["5", "5", "5", "5", "5"]),
  product("BTC", "Bitcoin", "WT-Onchain", ["1", "1", "1", "1", "1"]),
];

const AUM_ROWS = [
  headerRow(),
  product("BTCW SW", "WisdomTree Physical Bitcoin", "WT-Europe", ["100", "101", "102", "103", "104"]),
  product("ETHW SW", "WisdomTree Physical Ethereum", "WT-Europe", ["20", "20", "20", "20", "20"]),
  product("LIST SW", "WisdomTree Physical Lido Staked Ether", "WT-Europe", ["3", "3", "3", "3", "3"]),
  product("SOLW SW", "WisdomTree Physical Solana", "WT-Europe", ["10", "10", "10", "10", "10"]),
  product("XRPW SW", "WisdomTree Physical XRP", "WT-Europe", ["8", "8", "8", "8", "8"]),
  product("XLMW SW", "WisdomTree Physical Stellar Lumens", "WT-Europe", ["4", "4", "4", "4", "4"]),
  product("ADAW SW", "WisdomTree Physical Cardano", "WT-Europe", ["2", "2", "2", "2", "2"]),
  product("DOTW SW", "WisdomTree Physical Polkadot", "WT-Europe", ["1", "1", "1", "1", "1"]),
  product("WALT SW", "WisdomTree Physical Crypto Altcoins", "WT-Europe", ["50", "50", "50", "50", "50"]),
  product("BTCW", "WisdomTree Bitcoin Fund", "WT-US", ["80", "80", "80", "80", "80"]),
];

function docsFromObservations(observations, extra = {}) {
  const map = new Map();
  for (const row of observations) {
    if (!map.has(row.nav_date)) map.set(row.nav_date, { nav_date: row.nav_date, funds: [] });
    map.get(row.nav_date).funds.push({ ...row, flags: [] });
  }
  for (const [date, funds] of Object.entries(extra)) {
    if (!map.has(date)) map.set(date, { nav_date: date, funds: [] });
    map.get(date).funds.push(...funds);
  }
  return map;
}

test("WisdomTree parsing keeps Europe single-asset products and treats blank flows as zero", () => {
  const flows = parseWisdomTreeSheet(INFLOW_ROWS, { blankAsZero: true });
  assert.equal(flows.get("BTCW SW").values.get("2026-12-08"), 0);
  assert.equal(flows.get("ETHW SW").values.get("2026-12-07"), 0);
  assert.equal(flows.get("BTCW SW").values.get("2026-12-07"), 1.5);
  assert.equal(isTrackedWisdomTreeProduct(flows.get("BTCW SW")), true);
  assert.equal(isTrackedWisdomTreeProduct(flows.get("WALT SW")), false);
  assert.equal(isTrackedWisdomTreeProduct(flows.get("BTCW")), false);
  assert.equal(isTrackedWisdomTreeProduct(flows.get("BTC")), false);

  const observations = wisdomTreeObservations(INFLOW_ROWS, AUM_ROWS);
  const tickers = [...new Set(observations.map((row) => row.ticker))].sort();
  assert.deepEqual(tickers, Object.keys(WISDOMTREE_PRODUCTS).sort());
  assert.equal(observations.some((row) => ["WALT SW", "BLOC SW", "WCRP SW", "MEGA SW", "BTCW", "BTC"].includes(row.ticker)), false);

  const blank = observations.find((row) => row.ticker === "BTCW SW" && row.nav_date === "2026-12-08");
  assert.equal(blank.flow, 0);
  assert.equal(blank.aum, 101_000_000);
  const monday = observations.find((row) => row.ticker === "BTCW SW" && row.nav_date === "2026-12-07");
  assert.equal(monday.flow, 1_500_000);
  assert.equal(monday.currency, "USD");
  assert.equal(dailyFlow(null, monday), 1_500_000);

  assert.equal(classifyFund({ issuer: "wisdomtree", ticker: "LIST SW", name: "WisdomTree Physical Lido Staked Ether" }).reason, "eth");
  assert.equal(classifyFund({ issuer: "wisdomtree", ticker: "SOLW SW", name: "WisdomTree Physical Solana" }).id, "sol");
  assert.equal(classifyFund({ issuer: "wisdomtree", ticker: "WALT SW", name: "WisdomTree Physical Crypto Altcoins" }).exclude, true);
});

test("WisdomTree flows land on the BTC, ETH, and altcoin weekly boards", () => {
  const observations = wisdomTreeObservations(INFLOW_ROWS, AUM_ROWS);
  const docs = docsFromObservations(observations);
  assert.equal(wisdomTreeBtcEthReady(docs, "2026-12-07"), true);
  const eu = buildEuBtcEthBoard(docs, { now: new Date("2026-12-14T12:00:00Z") });
  assert.deepEqual(eu.issuers, ["wisdomtree"]);
  assert.equal(eu.panels[0].funds.some((row) => row.ticker === "BTCW SW" && row.name === "WisdomTree"), true);
  assert.equal(eu.panels[1].funds.some((row) => row.ticker === "LIST SW" || row.ticker === "ETHW SW"), true);
  assert.equal(eu.panels[0].netFlow, (1.5 + 0 + -0.25 + 0 + 2) * 1_000_000);

  const alt = buildAltcoinBoard(docs, { now: new Date("2026-12-14T12:00:00Z") });
  assert.deepEqual(alt.issuers, ["wisdomtree"]);
  assert.equal(alt.rows.some((row) => row.name === "Solana"), true);
  assert.equal(alt.rows.some((row) => row.name === "Lido DAO"), false);
  assert.equal(alt.rows.some((row) => row.name === "Bitcoin" || row.name === "Ethereum"), false);
});

test("missing CoinShares on the altcoin card drops that issuer and still builds", () => {
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const days = {};
  for (const date of week) {
    days[date] = [
      {
        issuer: "21shares",
        ticker: "AXRP",
        name: "21shares XRP ETP",
        currency: "USD",
        nav_per_share: 10,
        units_outstanding: date === "2026-12-07" ? 100 : 110,
        aum: 200_000_000,
        flags: [],
        nav_date: date,
      },
    ];
  }
  days["2026-12-04"] = [
    {
      issuer: "21shares",
      ticker: "AXRP",
      name: "21shares XRP ETP",
      currency: "USD",
      nav_per_share: 10,
      units_outstanding: 100,
      aum: 200_000_000,
      flags: [],
      nav_date: "2026-12-04",
    },
  ];
  days["2026-12-11"].push({
    issuer: "coinshares",
    ticker: "XRPL",
    name: "CoinShares XRP ETP",
    currency: "USD",
    nav_per_share: 2,
    units_outstanding: 12,
    aum: 24,
    flags: [],
    nav_date: "2026-12-11",
  });
  const docs = new Map(Object.entries(days).map(([date, funds]) => [date, { nav_date: date, funds }]));
  const issuers = altcoinIssuers(docs, "2026-12-07");
  assert.equal(issuers.includes("coinshares"), false);
  assert.deepEqual(issuers, ["21shares"]);
  const board = buildAltcoinBoard(docs, { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(board.rows[0].name, "Ripple");
  assert.equal(board.rows[0].flow, 100);
  assert.deepEqual(board.issuers, ["21shares"]);
});

test("both weekly cards omit a missing issuer logo and keep the date-only Updated footer", async () => {
  const eu = await readFile(new URL("../components/share/EuBtcEthEtpCard.tsx", import.meta.url), "utf8");
  const alt = await readFile(new URL("../components/share/AltcoinFlowboardCard.tsx", import.meta.url), "utf8");
  for (const source of [eu, alt]) {
    assert.match(source, /wisdomtree\.png/);
    assert.match(source, /issuers \|\| \[\]/);
    assert.match(source, /index > 0 \? <div className="sep"/);
    assert.match(source, /Updated:/);
    assert.match(source, /formatShareUpdated/);
  }
  assert.match(eu, /grid-template-columns:max-content minmax\(0,1fr\)/);
  assert.match(eu, /column-gap:12px/);
});
