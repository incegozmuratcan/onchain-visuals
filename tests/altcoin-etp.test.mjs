import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildAltcoinBoard, buildAltcoinBoardFromDir, classifyFund, formatAum, formatFlow, resolveAltcoinLogo } from "../scripts/etp/altcoin.mjs";

function fund(partial) {
  return {
    issuer: "21shares",
    currency: "USD",
    nav_per_share: 10,
    units_outstanding: 100,
    aum: 1000,
    flags: [],
    ...partial,
  };
}

function docsFrom(days) {
  const map = new Map();
  for (const [date, funds] of Object.entries(days)) {
    map.set(date, { nav_date: date, funds: funds.map((row) => ({ ...row, nav_date: date })) });
  }
  return map;
}

test("classification uses Ripple and Hyperliquid and drops BTC, ETH, ABBA, and baskets", () => {
  assert.deepEqual(classifyFund(fund({ ticker: "AXRP", name: "21shares XRP ETP" })), {
    exclude: false,
    id: "xrp",
    name: "Ripple",
  });
  assert.equal(classifyFund(fund({ ticker: "HYPE", name: "21shares Hyperliquid Staking ETP" })).name, "Hyperliquid");
  assert.equal(classifyFund(fund({ ticker: "ABTC", name: "21shares Bitcoin ETP" })).reason, "btc");
  assert.equal(classifyFund(fund({ ticker: "AETH", name: "21shares Ethereum Staking ETP" })).reason, "eth");
  assert.equal(classifyFund(fund({ ticker: "ABBA", name: "21shares Bitcoin Ethereum Core ETP", currency: "CHF" })).reason, "chf-abba");
  assert.equal(classifyFund(fund({ ticker: "HODL", name: "21shares Crypto Basket Index ETP" })).reason, "basket");
  assert.equal(resolveAltcoinLogo("xrp").logoSource, "fixed");
  assert.equal(resolveAltcoinLogo("xrp", { approvedUrl: "https://example.com/xrp.png" }).logoSource, "approved");
  assert.equal(resolveAltcoinLogo("near").logoPlain, true);
  assert.equal(resolveAltcoinLogo("ada").logoSource, "defillama");
  assert.match(formatAum(368_400_000), /^\$368M$/);
  assert.equal(formatAum(5_900_000), "$5.9M");
  assert.equal(formatAum(800_000), "$0.8M");
  assert.equal(formatFlow(-710_000), "−$0.71M");
  assert.equal(formatFlow(1_150_000), "+$1.15M");
});

test("the board ranks altcoin flows, keeps CoinShares AUM, and does not invent the prior week", () => {
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const days = {};
  for (const date of week) {
    const xrpUnits = date === "2026-12-07" ? 100 : 110;
    days[date] = [
      fund({ ticker: "AXRP", name: "21shares XRP ETP", units_outstanding: xrpUnits, nav_per_share: 10, aum: 200_000_000 }),
      fund({ ticker: "ASOL", name: "21shares Solana Staking ETP", units_outstanding: 50, nav_per_share: 10, aum: 50_000_000 }),
      fund({ ticker: "ABTC", name: "21shares Bitcoin ETP", units_outstanding: 1_000_000, nav_per_share: 10, aum: 9_000_000_000 }),
      fund({ ticker: "ABBA", name: "21shares Bitcoin Ethereum Core ETP", currency: "CHF", units_outstanding: 5, nav_per_share: 10, aum: 50 }),
    ];
  }
  days["2026-12-11"].push(
    fund({
      issuer: "coinshares",
      ticker: "XRPL",
      name: "CoinShares XRP ETP",
      units_outstanding: null,
      nav_per_share: 28,
      aum: 90_000_000,
    }),
  );
  const board = buildAltcoinBoard(docsFrom(days), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(board.periodLabel, "DEC 7–11");
  assert.equal(board.rows[0].name, "Ripple");
  assert.equal(board.rows[0].flow, 100);
  assert.equal(board.rows[0].formattedAum, "$200M");
  assert.equal(board.issuers.includes("coinshares"), false);
  assert.equal(board.rows.some((row) => row.name === "Bitcoin"), false);
  assert.equal(board.prior.value, null);
  assert.equal(board.prior.hint, null);
  assert.equal(board.prior.formattedValue, "—");
  assert.doesNotMatch(JSON.stringify(board), /3\.60/);
});

test("a prior week with the same issuers is shown, and a new issuer makes it a dash", () => {
  function fill(startUnits, extra = []) {
    const dates = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
    const days = {};
    dates.forEach((date, index) => {
      days[date] = [
        fund({
          ticker: "AXRP",
          name: "21shares XRP ETP",
          units_outstanding: startUnits + index * 10,
          nav_per_share: 100,
          aum: 1_000_000,
        }),
        ...extra.filter((row) => !row.only || row.only === date).map(({ only, ...row }) => row),
      ];
    });
    return days;
  }
  const incompleteCoinShares = fill(100, [
    {
      only: "2026-12-10",
      issuer: "coinshares",
      ticker: "XRPL",
      name: "CoinShares XRP ETP",
      units_outstanding: 10,
      nav_per_share: 2,
      aum: 20,
    },
    {
      only: "2026-12-11",
      issuer: "coinshares",
      ticker: "XRPL",
      name: "CoinShares XRP ETP",
      units_outstanding: 12,
      nav_per_share: 2,
      aum: 24,
    },
  ]);
  const withoutCoinShares = buildAltcoinBoard(docsFrom(incompleteCoinShares), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(withoutCoinShares.issuers.includes("coinshares"), false);
  assert.equal(typeof withoutCoinShares.prior.value, "number");

  const days = fill(100);
  for (const date of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]) {
    days[date].push(
      fund({
        issuer: "bitwise",
        ticker: "AXRPB",
        name: "Bitwise XRP ETP",
        units_outstanding: date === "2026-12-07" ? 10 : 20,
        nav_per_share: 2,
        aum: 40,
      }),
    );
  }
  days["2026-12-04"].push(
    fund({
      issuer: "bitwise",
      ticker: "AXRPB",
      name: "Bitwise XRP ETP",
      units_outstanding: 10,
      nav_per_share: 2,
      aum: 20,
    }),
  );
  const withNewIssuer = buildAltcoinBoard(docsFrom(days), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(withNewIssuer.issuers.includes("bitwise"), true);
  assert.equal(withNewIssuer.prior.formattedValue, "—");
  assert.equal(withNewIssuer.prior.hint, null);
  const sameIssuers = buildAltcoinBoard(docsFrom(fill(100)), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(typeof sameIssuers.prior.value, "number");
  assert.notEqual(sameIssuers.prior.formattedValue, "—");
  assert.equal(sameIssuers.rows[0].name, "Ripple");
});

test("Dec 7–11 counts Monday against the prior Friday and matches the saved totals", async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../data/etp");
  const board = await buildAltcoinBoardFromDir(dir, { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(board.formattedNet, "+$3.31M");
  assert.equal(board.formattedIn, "+$6.01M");
  assert.equal(board.formattedOut, "−$2.70M");
  assert.equal(board.inflowCount, 12);
  assert.equal(board.outflowCount, 3);
  assert.equal(board.rows.length, 10);
  assert.equal(board.totalOutflow, board.outflows);
  assert.deepEqual(board.issuers, ["21shares", "bitwise", "vaneck", "wisdomtree"]);
  assert.deepEqual(
    board.rows.map((row) => [row.name, row.formattedFlow]),
    [
      ["Solana", "+$2.59M"],
      ["Polygon", "−$1.81M"],
      ["Ripple", "+$1.76M"],
      ["Hyperliquid", "−$0.75M"],
      ["Algorand", "+$0.27M"],
      ["Zcash", "+$0.26M"],
      ["Dogecoin", "+$0.18M"],
      ["NEAR", "+$0.18M"],
      ["Bittensor", "+$0.18M"],
      ["Polkadot", "+$0.18M"],
    ],
  );
  assert.equal(board.rows.find((row) => row.topIn)?.name, "Solana");
  assert.equal(board.rows.find((row) => row.topOut)?.name, "Polygon");
  assert.equal(board.prior.formattedValue, "—");
});

test("hero totals, counts, and prior week include altcoins beyond the top 10 rows", () => {
  const assets = [
    ["AXRP", "21shares XRP ETP", 12, 2],
    ["ASOL", "21shares Solana Staking ETP", 11, 2],
    ["APOL", "21shares Polygon ETP", 10, 2],
    ["AHYP", "21shares Hyperliquid Staking ETP", 9, 2],
    ["AALG", "21shares Algorand ETP", 8, 2],
    ["ADOT", "21shares Polkadot ETP", 7, 2],
    ["ADGE", "21shares Dogecoin ETP", -6, 2],
    ["ANEA", "21shares NEAR ETP", -5, 2],
    ["ATAO", "21shares Bittensor ETP", 4, 2],
    ["AARB", "21shares Arbitrum ETP", 3, 2],
    ["AHBA", "21shares Hedera ETP", 2, 2],
    ["AADA", "21shares Cardano ETP", -1, 2],
  ];
  const priorWeek = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const days = {};
  for (const date of [...priorWeek, ...week]) {
    days[date] = assets.map(([ticker, name, currentDelta, priorDelta]) => {
      const priorUnits = date >= "2026-12-01" ? 100 + priorDelta : 100;
      const units =
        date >= "2026-12-08" ? 100 + priorDelta + currentDelta : date >= "2026-12-07" ? 100 + priorDelta : priorUnits;
      return fund({ ticker, name, units_outstanding: units, nav_per_share: 10, aum: 1_000 });
    });
  }
  const board = buildAltcoinBoard(docsFrom(days), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(board.rows.length, 10);
  assert.deepEqual(
    board.rows.map((row) => row.name),
    ["Ripple", "Solana", "Polygon", "Hyperliquid", "Algorand", "Polkadot", "Dogecoin", "NEAR", "Bittensor", "Arbitrum"],
  );
  assert.equal(board.rows.some((row) => row.name === "Hedera" || row.name === "Cardano"), false);
  assert.equal(board.inflows, 660);
  assert.equal(board.outflows, -120);
  assert.equal(board.net, 540);
  assert.equal(board.inflowCount, 9);
  assert.equal(board.outflowCount, 3);
  assert.equal(board.totalOutflow, -120);
  assert.equal(board.rows.find((row) => row.topIn)?.name, "Ripple");
  assert.equal(board.rows.find((row) => row.topOut)?.name, "Dogecoin");
  assert.equal(board.prior.value, 240);
  assert.equal(board.prior.formattedValue, "+$0.00M");
});

test("Dec 14–18 hero totals include every altcoin with a non-zero weekly flow", async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../data/etp");
  const board = await buildAltcoinBoardFromDir(dir, { now: new Date("2026-12-19T12:00:00Z") });
  assert.equal(board.periodLabel, "DEC 14–18");
  assert.equal(board.formattedNet, "−$0.63M");
  assert.equal(board.formattedIn, "+$3.80M");
  assert.equal(board.formattedOut, "−$4.43M");
  assert.equal(board.inflowCount, 17);
  assert.equal(board.outflowCount, 9);
  assert.equal(board.rows.length, 10);
  assert.equal(board.totalOutflow, board.outflows);
  assert.equal(board.prior.formattedValue, "—");
  assert.deepEqual(board.issuers, ["21shares", "coinshares", "bitwise", "vaneck", "wisdomtree"]);
  assert.deepEqual(
    board.rows.map((row) => row.name),
    ["NEAR", "Solana", "Uniswap", "Hyperliquid", "Zcash", "Algorand", "Ripple", "Cardano", "Ondo", "Bittensor"],
  );
});

test("a missing weekday snapshot blocks the card", () => {
  const days = {};
  for (const date of ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"]) {
    days[date] = [fund({ ticker: "AXRP", name: "21shares XRP ETP", units_outstanding: 10, nav_per_share: 1, aum: 10 })];
  }
  assert.throws(
    () => buildAltcoinBoard(docsFrom(days), { now: new Date("2026-12-14T12:00:00Z") }),
    /missing 2026-12-08/,
  );
});
