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
  assert.equal(board.rows[0].formattedAum, "$290M");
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
  const days = fill(100, [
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
  const withNewIssuer = buildAltcoinBoard(docsFrom(days), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(withNewIssuer.prior.formattedValue, "—");
  assert.equal(withNewIssuer.prior.hint, null);
  const sameIssuers = buildAltcoinBoard(docsFrom(fill(100)), { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(typeof sameIssuers.prior.value, "number");
  assert.notEqual(sameIssuers.prior.formattedValue, "—");
  assert.equal(sameIssuers.rows[0].name, "Ripple");
});

test("Dec 7–11 keeps only in-week baselines and matches the approved totals", async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../data/etp");
  const board = await buildAltcoinBoardFromDir(dir, { now: new Date("2026-12-14T12:00:00Z") });
  assert.equal(board.formattedNet, "−$0.71M");
  assert.equal(board.formattedIn, "+$2.10M");
  assert.equal(board.formattedOut, "−$2.81M");
  assert.deepEqual(
    board.rows.map((row) => [row.name, row.formattedFlow]),
    [
      ["Ripple", "+$1.15M"],
      ["Solana", "−$1.11M"],
      ["Polygon", "−$0.95M"],
      ["Hyperliquid", "−$0.75M"],
      ["Algorand", "+$0.27M"],
      ["Dogecoin", "+$0.18M"],
      ["NEAR", "+$0.18M"],
      ["Bittensor", "+$0.18M"],
      ["Arbitrum", "+$0.08M"],
      ["Hedera", "+$0.06M"],
    ],
  );
  assert.equal(board.prior.formattedValue, "—");
  assert.equal(board.rows.some((row) => row.name === "Zcash" || row.name === "Sui"), false);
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
