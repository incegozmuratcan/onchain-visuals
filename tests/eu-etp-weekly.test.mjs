import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { weekdayFlowBaseline } from "../scripts/etp/flows.mjs";
import { buildEuBtcEthBoard, buildEuBtcEthBoardFromDir, coinsharesBtcEthReady } from "../scripts/etp/btcEthWeekly.mjs";
import { coinsharesFlowsStatus } from "../scripts/etp/altcoin.mjs";
import { decideEtpWeeklyShare, etpWindowOpen } from "../scripts/x-etp-weekly-gate.mjs";

function fund(partial) {
  return {
    issuer: "21shares",
    currency: "USD",
    nav_per_share: 10,
    units_outstanding: 100,
    aum: 1_700_000_000,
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

function fillWeek(units, extra = []) {
  const days = {};
  for (const date of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]) {
    days[date] = [
      fund({
        ticker: "CBTC",
        name: "21shares Bitcoin ETP",
        units_outstanding: units,
        aum: 1_700_000_000,
      }),
      fund({
        issuer: "vaneck",
        ticker: "VETH",
        name: "VanEck Ethereum ETN",
        units_outstanding: units,
        aum: 415_000_000,
      }),
      ...extra,
    ];
  }
  return days;
}

async function loadCaptions() {
  const dir = await mkdtemp(path.join(tmpdir(), "etp-caption-test-"));
  const compile = (source) =>
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
  await writeFile(path.join(dir, "btcEthEtfWeeklyCaption.mjs"), compile(await read("../lib/onchain/btcEthEtfWeeklyCaption.ts")));
  await writeFile(path.join(dir, "chain-x-handles.mjs"), compile(await read("../lib/share/chain-x-handles.ts")));
  for (const name of ["euBtcEthEtpWeeklyCaption.ts", "altcoinEtpWeeklyCaption.ts"]) {
    const js = compile(await read(`../lib/onchain/${name}`))
      .replaceAll('from "./btcEthEtfWeeklyCaption"', 'from "./btcEthEtfWeeklyCaption.mjs"')
      .replaceAll('from "@/lib/share/chain-x-handles"', 'from "./chain-x-handles.mjs"');
    await writeFile(path.join(dir, name.replace(/\.ts$/, ".mjs")), js);
  }
  const eu = await import(pathToFileURL(path.join(dir, "euBtcEthEtpWeeklyCaption.mjs")).href);
  const alt = await import(pathToFileURL(path.join(dir, "altcoinEtpWeeklyCaption.mjs")).href);
  return { eu, alt };
}

test("Monday uses the prior Friday print and stays blank when that snapshot is missing", () => {
  const thursdayOnly = [
    { nav_date: "2026-12-03", units_outstanding: 1, nav_per_share: 2 },
    { nav_date: "2026-12-07", units_outstanding: 5, nav_per_share: 2 },
  ];
  assert.equal(weekdayFlowBaseline(thursdayOnly, 1, "2026-12-07"), null);
  const withFriday = [
    { nav_date: "2026-12-03", units_outstanding: 1, nav_per_share: 2 },
    { nav_date: "2026-12-04", units_outstanding: 4, nav_per_share: 2 },
    { nav_date: "2026-12-07", units_outstanding: 9, nav_per_share: 2 },
    { nav_date: "2026-12-08", units_outstanding: 11, nav_per_share: 2 },
  ];
  assert.equal(weekdayFlowBaseline(withFriday, 2, "2026-12-07").nav_date, "2026-12-04");
  assert.equal(weekdayFlowBaseline(withFriday, 3, "2026-12-07").nav_date, "2026-12-07");

  const now = new Date("2026-12-14T12:00:00Z");
  const missingFriday = buildEuBtcEthBoard(docsFrom(fillWeek(100)), { now });
  assert.equal(missingFriday.panels[0].days[0].formattedValue, "—");
  assert.equal(missingFriday.panels[1].days[0].formattedValue, "—");

  const days = fillWeek(2_000_000);
  days["2026-12-04"] = [
    fund({ ticker: "CBTC", name: "21shares Bitcoin ETP", units_outstanding: 1_000_000, aum: 1_700_000_000 }),
    fund({ issuer: "vaneck", ticker: "VETH", name: "VanEck Ethereum ETN", units_outstanding: 1_000_000, aum: 415_000_000 }),
  ];
  days["2026-12-07"] = [
    fund({ ticker: "CBTC", name: "21shares Bitcoin ETP", units_outstanding: 2_000_000, aum: 1_700_000_000 }),
    fund({ issuer: "vaneck", ticker: "VETH", name: "VanEck Ethereum ETN", units_outstanding: 2_000_000, aum: 415_000_000 }),
  ];
  const withPriorFriday = buildEuBtcEthBoard(docsFrom(days), { now });
  assert.equal(withPriorFriday.panels[0].days[0].formattedValue, "+$10.0M");
  assert.equal(withPriorFriday.panels[0].formattedNet, "+$10.0M");
  assert.equal(withPriorFriday.panels[0].metricLabel, "Net inflow");
  assert.equal(withPriorFriday.panels[0].formattedAum, "$1.7B");
  assert.equal(withPriorFriday.panels[1].formattedAum, "$415M");
  assert.equal(withPriorFriday.panels[0].priorWeek.formattedValue, "—");
  assert.equal(withPriorFriday.panels[0].funds[0].ticker, "CBTC");
  assert.equal(withPriorFriday.panels[0].funds[0].name, "21Shares");
});

test("CoinShares is left off the BTC and ETH panels, and a different issuer set keeps the prior week blank", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const days = fillWeek(2_000_000);
  for (const date of ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) {
    days[date] = [
      fund({ ticker: "CBTC", name: "21shares Bitcoin ETP", units_outstanding: 1_000_000, aum: 100 }),
    ];
  }
  for (const date of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]) {
    days[date].push(
      fund({
        issuer: "bitwise",
        ticker: "BTC1",
        name: "Bitwise Physical Bitcoin ETP",
        units_outstanding: date === "2026-12-07" ? 10 : 20,
        nav_per_share: 10,
        aum: 200,
      }),
    );
  }
  days["2026-12-11"].push(
    fund({
      issuer: "coinshares",
      ticker: "BITC",
      name: "CoinShares Bitcoin ETP",
      units_outstanding: 9_000_000,
      nav_per_share: 50,
      aum: 9_000_000_000,
    }),
  );
  const board = buildEuBtcEthBoard(docsFrom(days), { now });
  const tickers = board.panels.flatMap((panel) => panel.funds.map((row) => row.ticker));
  assert.equal(tickers.includes("BITC"), false);
  assert.equal(board.panels[0].priorWeek.formattedValue, "—");
});

test("a complete CoinShares week is counted, and a missing day leaves the three issuers", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const partial = fillWeek(1_000_000);
  partial["2026-12-11"].push(
    fund({
      issuer: "coinshares",
      ticker: "BITC",
      name: "CoinShares Bitcoin ETP",
      units_outstanding: 5_000_000,
      nav_per_share: 10,
      aum: 80_000_000,
    }),
  );
  const leftOut = buildEuBtcEthBoard(docsFrom(partial), { now });
  assert.equal(leftOut.coinsharesIncluded, false);
  assert.equal(coinsharesBtcEthReady(docsFrom(partial), "2026-12-07"), false);
  assert.deepEqual(leftOut.issuers, ["21shares", "vaneck"]);
  assert.equal(leftOut.panels.some((panel) => panel.funds.some((row) => row.name === "CoinShares")), false);

  const dates = ["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const days = {};
  for (const date of dates) {
    const btcUnits = date >= "2026-12-07" ? 2_000_000 : 1_000_000;
    days[date] = [
      fund({ ticker: "CBTC", name: "21shares Bitcoin ETP", units_outstanding: 1_000_000, aum: 1_000_000_000 }),
      fund({ issuer: "vaneck", ticker: "VETH", name: "VanEck Ethereum ETN", units_outstanding: 1_000_000, aum: 400_000_000 }),
      fund({
        issuer: "coinshares",
        ticker: "BITC",
        name: "CoinShares Bitcoin ETP",
        units_outstanding: btcUnits,
        nav_per_share: 10,
        aum: 80_000_000,
      }),
      fund({
        issuer: "coinshares",
        ticker: "ETHE",
        name: "CoinShares Ethereum ETP",
        units_outstanding: 500_000,
        nav_per_share: 10,
        aum: 20_000_000,
      }),
    ];
  }
  const included = buildEuBtcEthBoard(docsFrom(days), { now });
  assert.equal(included.coinsharesIncluded, true);
  assert.deepEqual(included.issuers, ["21shares", "coinshares", "vaneck"]);
  assert.equal(included.panels[0].days[0].formattedValue, "+$10.0M");
  assert.equal(included.panels[0].formattedNet, "+$10.0M");
  assert.equal(included.panels[0].funds[0].ticker, "BITC");
  assert.equal(included.panels[0].funds[0].name, "CoinShares");
  assert.equal(included.panels[0].formattedAum, "$1.1B");
  assert.equal(included.panels[1].formattedAum, "$420M");
  assert.equal(included.panels[0].priorWeek.formattedValue, "$0.0M");
  assert.equal(included.panels[1].priorWeek.formattedValue, "$0.0M");

  days["2026-12-09"] = days["2026-12-09"].map((row) =>
    row.ticker === "ETHE" ? { ...row, units_outstanding: null } : row,
  );
  const dropped = buildEuBtcEthBoard(docsFrom(days), { now });
  assert.equal(dropped.coinsharesIncluded, false);
  assert.deepEqual(dropped.issuers, ["21shares", "vaneck"]);
  assert.equal(dropped.panels[0].formattedNet, "$0.0M");
  assert.equal(dropped.panels[0].funds.some((row) => row.ticker === "BITC"), false);
});

test("captions cover inflow counts, outflows, and approved handles only", async () => {
  const { eu, alt } = await loadCaptions();
  const board = {
    monday: "2026-12-07",
    friday: "2026-12-11",
    panels: [
      {
        asset: "BTC",
        netFlow: 41_600_000,
        inflowFunds: [
          { issuer: "21shares", name: "21Shares", flow: 19_100_000 },
          { issuer: "vaneck", name: "VanEck", flow: 7_000_000 },
          { issuer: "bitwise", name: "Bitwise", flow: 6_600_000 },
        ],
      },
      { asset: "ETH", netFlow: -4_100_000, inflowFunds: [] },
    ],
  };
  assert.equal(
    eu.buildEuBtcEthEtpWeeklyCaption(board),
    "European Bitcoin ETPs recorded $41.6 million in net inflows during the week of Dec 7 – Dec 11, while European Ethereum ETPs saw $4.1 million in net outflows over the same week.\n\n@21shares @vaneck_us @Bitwise",
  );
  const tagged = eu.buildEuBtcEthEtpWeeklyCaption(board, (name) =>
    ({ "21Shares": "21shares", Bitwise: "Bitwise", VanEck: "vaneck_us", Bitcoin: "bitcoin" })[name] || null,
  );
  assert.equal(tagged.endsWith("\n\n@21shares @vaneck_us @Bitwise"), true);
  assert.doesNotMatch(tagged, /@bitcoin/i);
  const noInflow = eu.buildEuBtcEthEtpWeeklyCaption({
    ...board,
    panels: [
      { asset: "BTC", netFlow: -1_000_000, inflowFunds: [] },
      { asset: "ETH", netFlow: -2_000_000, inflowFunds: [] },
    ],
  });
  assert.equal(noInflow.includes("\n"), false);
  assert.match(noInflow, /net outflows during the week of Dec 7 – Dec 11/);

  const coins = (rows) => ({ monday: "2026-12-07", friday: "2026-12-11", inflowLeaders: rows, totalOutflow: -2_810_000 });
  const three = alt.buildAltcoinEtpWeeklyCaption(
    coins([
      { id: "sol", name: "Solana", flow: 1_200_000 },
      { id: "xrp", name: "Ripple", flow: 900_000 },
      { id: "link", name: "Chainlink", flow: 400_000 },
    ]),
  );
  assert.equal(
    three,
    "Solana was Europe's favorite altcoin this week with $1.2 million, while XRP added $900.0 thousand and Chainlink $400.0 thousand.\n\nWeek of Dec 7 – Dec 11.\n\n@solana @Ripple @chainlink",
  );
  assert.doesNotMatch(three, /Ripple was|while Ripple/);
  const two = alt.buildAltcoinEtpWeeklyCaption(
    coins([
      { id: "sol", name: "Solana", flow: 2_000_000 },
      { id: "ada", name: "Cardano", flow: 1_000_000 },
    ]),
  );
  assert.match(two, /^European investors picked two altcoins this week: Solana with \$2\.0 million and Cardano with \$1\.0 million\./);
  assert.match(two, /@solana @Cardano$/);
  const one = alt.buildAltcoinEtpWeeklyCaption(coins([{ id: "sol", name: "Solana", flow: 2_000_000 }]));
  assert.match(one, /^Only one altcoin caught Europe's attention this week: Solana, with \$2\.0 million in fresh inflows\./);
  assert.match(one, /@solana$/);
  const none = alt.buildAltcoinEtpWeeklyCaption(coins([]));
  assert.equal(
    none,
    "No new money for altcoins in Europe this week. Investors pulled a net $2.8 million from altcoin ETPs.",
  );
  assert.doesNotMatch(none, /@|Week of/);
});

test("EU and altcoin windows stay on Saturday and skip a recorded week", () => {
  const saturdayAfternoon = new Date("2026-12-12T13:30:00Z");
  const saturdayEvening = new Date("2026-12-12T17:30:00Z");
  const saturdayLate = new Date("2026-12-12T20:45:00Z");
  assert.equal(etpWindowOpen(saturdayAfternoon, { weekday: 6, startHour: 16 }), true);
  assert.equal(etpWindowOpen(saturdayAfternoon, { weekday: 6, startHour: 20 }), false);
  assert.equal(etpWindowOpen(saturdayEvening, { weekday: 6, startHour: 20 }), true);
  assert.equal(etpWindowOpen(saturdayLate, { weekday: 6, startHour: 16 }), false);
  const window = { weekday: 6, startHour: 20, label: "evening" };
  assert.equal(
    decideEtpWeeklyShare({
      weekStart: "2026-12-07",
      dryRun: true,
      posts: [{ date: "2026-12-07", mode: "dry-run" }],
      now: saturdayEvening,
      window,
    }).reason,
    "already_posted",
  );
  assert.equal(
    decideEtpWeeklyShare({
      weekStart: "2026-11-30",
      dryRun: false,
      posts: [{ date: "2026-12-07", mode: "live" }],
      now: saturdayEvening,
      window,
    }).reason,
    "no_backfill",
  );
  const blocked = decideEtpWeeklyShare({
    weekStart: "2026-12-07",
    dryRun: false,
    posts: [],
    now: saturdayEvening,
    window,
    block: { reason: "coinshares_flows", message: "CoinShares altcoin flows cannot be computed for the week of 2026-12-07." },
  });
  assert.equal(blocked.proceed, false);
  assert.match(blocked.message, /CoinShares/);
});

test("approved handles resolve the names the ETP captions pass", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "handles-"));
  const source = await readFile(new URL("../lib/share/chain-x-handles.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  await writeFile(path.join(dir, "handles.mjs"), js);
  const handles = await import(pathToFileURL(path.join(dir, "handles.mjs")).href);
  assert.equal(handles.chainXHandle("XRP"), "Ripple");
  assert.equal(handles.chainXHandle("Dogecoin"), "dogecoin");
  assert.equal(handles.chainXHandle("Hedera"), "hedera");
  assert.equal(handles.chainXHandle("Algorand"), "Algorand");
  assert.equal(handles.chainXHandle("Bittensor"), "opentensor");
  assert.equal(handles.chainXHandle("Uniswap"), "Uniswap");
  assert.equal(handles.chainXHandle("UNI"), "Uniswap");
  assert.equal(handles.chainXHandle("Zcash"), "Zcash");
  assert.equal(handles.chainXHandle("ZEC"), "Zcash");
  assert.equal(handles.chainXHandle("Ondo"), "Ondo");
  assert.equal(handles.chainXHandle("21Shares"), "21shares");
  assert.equal(handles.chainXHandle("VanEck"), "vaneck_us");
  assert.equal(handles.chainXHandle("Bitwise"), "Bitwise");
  assert.equal(handles.chainXHandle("CoinShares"), "CoinSharesCo");
  assert.equal(handles.chainXHandle("Bitcoin"), null);
  assert.equal(handles.chainXHandle("BTC"), null);
});

test("workflows stay dry-run unless dispatched with dry_run false", async () => {
  const eu = await readFile(new URL("../.github/workflows/x-eu-btc-eth-etp-weekly.yml", import.meta.url), "utf8");
  const alt = await readFile(new URL("../.github/workflows/x-altcoin-etp-weekly.yml", import.meta.url), "utf8");
  for (const workflow of [eu, alt]) {
    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /dry_run:[\s\S]*default:\s*true/);
    assert.match(workflow, /vars\.X_DRY_RUN/);
  }
  assert.match(eu, /cron: "30 17 \* \* 6"/);
  assert.match(eu, /cron: "30 18 \* \* 6"/);
  assert.match(alt, /cron: "30 13 \* \* 6"/);
  assert.match(alt, /cron: "30 14 \* \* 6"/);
  assert.match(eu, /scripts\/x-etp-weekly\.mjs eu-btc-eth/);
  assert.match(alt, /CoinShares/);
});

test("the saved Dec 7–11 week builds, and a missing CoinShares week stays off the card", async () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "../data/etp");
  const now = new Date("2026-12-15T12:00:00Z");
  const board = await buildEuBtcEthBoardFromDir(dir, { now });
  assert.equal(board.periodLabel, "DEC 7–11");
  assert.equal(board.panels[0].asset, "BTC");
  assert.equal(board.panels[1].asset, "ETH");
  assert.equal(board.panels[0].days.map((day) => day.label).join(","), "Mon,Tue,Wed,Thu,Fri");
  assert.equal(board.panels.every((panel) => panel.funds.length <= 3), true);
  assert.equal(board.coinsharesIncluded, false);
  assert.deepEqual(board.issuers, ["21shares", "bitwise", "vaneck", "wisdomtree"]);
  assert.equal(board.panels.some((panel) => panel.funds.some((row) => row.name === "CoinShares")), false);
  assert.equal(board.panels[0].funds.some((row) => row.ticker === "BTCW SW"), true);
  const { loadDocs } = await import("../scripts/etp/store.mjs");
  const status = coinsharesFlowsStatus(await loadDocs(dir), board.monday);
  assert.equal(status.ok, false);
  assert.match(status.reason, /CoinShares/);
});
