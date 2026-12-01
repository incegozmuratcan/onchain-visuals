import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { decideChainRevenuePeriodShare } from "../scripts/x-chain-revenue-period-gate.mjs";

async function loadTs(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const dir = await mkdtemp(join(tmpdir(), "chain-revenue-period-"));
  const file = join(dir, "module.mjs");
  await writeFile(file, js);
  return import(pathToFileURL(file).href);
}

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const cr = await loadTs("../lib/onchain/chainRevenueDaily.ts");
const caption = await loadTs("../lib/onchain/chainRevenueCaption.ts");
const handles = await loadTs("../lib/share/chain-x-handles.ts");

const TOP = ["tron", "ethereum", "base", "hyperliquid-l1", "polygon", "bsc", "solana", "robinhood-chain", "arbitrum", "avalanche"];

function day(scale = 1, { drop = [], extra = {} } = {}) {
  const out = {};
  TOP.forEach((slug, index) => {
    if (!drop.includes(slug)) out[slug] = (600_000 / (index + 1)) * scale;
  });
  for (let i = 0; i < 90; i += 1) out[`small-${i}`] = 10 + i;
  Object.assign(out, extra);
  return out;
}

function fill(start, end, make) {
  const days = {};
  for (const date of cr.utcDaysInclusive(start, end)) days[date] = make(date);
  return days;
}

test("the last completed UTC week is the Monday–Sunday before today", () => {
  assert.deepEqual(cr.lastCompletedUtcWeek(new Date("2026-11-22T20:34:00Z")), {
    start: "2026-11-09",
    end: "2026-11-15",
  });
  assert.deepEqual(cr.lastCompletedUtcWeek(new Date("2026-11-23T13:00:00Z")), {
    start: "2026-11-16",
    end: "2026-11-22",
  });
  assert.deepEqual(cr.previousUtcWeek("2026-11-09"), { start: "2026-11-02", end: "2026-11-08" });
});

test("the last completed UTC month is the previous calendar month", () => {
  assert.deepEqual(cr.lastCompletedUtcMonth(new Date("2026-11-22T20:34:00Z")), {
    start: "2026-10-01",
    end: "2026-10-31",
  });
  assert.deepEqual(cr.lastCompletedUtcMonth(new Date("2026-12-01T13:00:00Z")), {
    start: "2026-11-01",
    end: "2026-11-30",
  });
  assert.deepEqual(cr.lastCompletedUtcMonth(new Date("2028-03-01T00:30:00Z")), {
    start: "2028-02-01",
    end: "2028-02-29",
  });
  assert.deepEqual(cr.previousUtcMonth("2026-10-01"), { start: "2026-09-01", end: "2026-09-30" });
});

test("a period is complete only when every day passes the daily gate", () => {
  const days = fill("2026-11-06", "2026-11-15", () => day());
  const ready = cr.assessChainRevenuePeriod(days, "2026-11-09", "2026-11-15", new Date("2026-11-22T13:00:00Z"));
  assert.equal(ready.complete, true, ready.message);
  assert.equal(ready.dates.length, 7);

  const broken = fill("2026-11-06", "2026-11-15", (date) =>
    date === "2026-11-12" ? day(1, { drop: ["tron"] }) : day(),
  );
  const blocked = cr.assessChainRevenuePeriod(broken, "2026-11-09", "2026-11-15", new Date("2026-11-16T10:00:00Z"));
  assert.equal(blocked.complete, false);
  assert.deepEqual(blocked.incompleteDates, ["2026-11-12"]);
});

test("period totals sum dailyRevenue and rank changes use the previous top 10", () => {
  const prior = fill("2026-11-02", "2026-11-08", () => day());
  const current = fill("2026-11-09", "2026-11-15", () =>
    day(1, { extra: { solana: 9_000_000, "new-chain": 2_000_000 }, drop: ["avalanche"] }),
  );
  const days = { ...prior, ...current };
  const priorTop = cr.topChainSlugs(cr.sumChainRevenue(days, "2026-11-02", "2026-11-08"));
  assert.equal(priorTop[0], "tron");
  assert.equal(priorTop[6], "solana");
  assert.equal(priorTop.includes("avalanche"), true);

  const one = cr.sumChainRevenue(days, "2026-11-09", "2026-11-09").tron;
  const week = cr.sumChainRevenue(days, "2026-11-09", "2026-11-15").tron;
  assert.equal(week, one * 7);

  const chains = TOP.concat("new-chain").map((slug) => ({
    slug,
    name: slug === "robinhood-chain" ? "Robinhood Chain" : slug,
    logoKey: slug,
  }));
  const ranked = cr.rankChainRevenuePeriod(days, "2026-11-09", "2026-11-15", chains, priorTop);
  assert.equal(ranked.rows.length, 10);
  assert.equal(ranked.rows[0].slug, "solana");
  assert.equal(ranked.rows[0].barPercent, 100);
  assert.deepEqual(ranked.rows[0].rankChange, { kind: "up", places: 6 });
  const robinhood = ranked.rows.find((row) => row.slug === "robinhood-chain");
  assert.equal(robinhood.name, "Robinhood");
  assert.deepEqual(robinhood.rankChange, { kind: "down", places: 1 });
  const entrant = ranked.rows.find((row) => row.slug === "new-chain");
  assert.equal(entrant.rankChange.kind, "new");
  assert.equal(ranked.rows.some((row) => row.slug === "avalanche"), false);
  assert.equal(cr.chainDisplayName("robinhood-chain", "Robinhood Chain"), "Robinhood Chain");
});

test("rank change badges are up, down, new, or nothing", () => {
  const prior = ["tron", "ethereum", "solana", "base"];
  assert.deepEqual(cr.chainRevenueRankChange("solana", 1, prior), { kind: "up", places: 2 });
  assert.deepEqual(cr.chainRevenueRankChange("tron", 3, prior), { kind: "down", places: 2 });
  assert.equal(cr.chainRevenueRankChange("ethereum", 2, prior), null);
  assert.deepEqual(cr.chainRevenueRankChange("base", 4, prior), null);
  assert.deepEqual(cr.chainRevenueRankChange("polygon", 5, prior), { kind: "new" });
});

test("weekly and monthly captions and card labels use the real period", () => {
  const week = caption.chainRevenueWeekCopy("2026-11-09", "2026-11-15");
  assert.equal(week.caption, "How much revenue did blockchains generate last week? (November 9 – November 15)");
  assert.equal(week.subtitle, "Revenue captured by the blockchains themselves, Nov 9–15, 2026.");
  assert.equal(week.panelDay, "NOV 9–15");
  assert.equal(week.panelYear, "2026");
  assert.equal(caption.buildChainRevenueWeeklyCaption("2026-11-09", "2026-11-15"), week.caption);

  const month = caption.chainRevenueMonthCopy("2026-10-01");
  assert.equal(month.caption, "How much revenue did blockchains generate over the full month of October 2026?");
  assert.equal(month.subtitle, "Revenue captured by the blockchains themselves, October 2026.");
  assert.equal(month.panelDay, "OCT");
  assert.equal(month.panelYear, "2026");

  const crossing = caption.chainRevenueWeekCopy("2026-12-28", "2027-01-03");
  assert.equal(
    crossing.caption,
    "How much revenue did blockchains generate last week? (December 28, 2026 – January 3, 2027)",
  );
  assert.equal(crossing.panelDay, "DEC 28–JAN 3");
  assert.doesNotMatch(`${week.caption} ${month.caption}`, /[#$]|yesterday|inflow|outflow/);
});

function rankChange(name, rank, prior) {
  const previous = prior[name];
  if (previous == null) return { kind: "new" };
  if (previous === rank) return null;
  if (rank < previous) return { kind: "up", places: previous - rank };
  return { kind: "down", places: rank - previous };
}

test("the monthly X caption names the total, the move, the leader, two risers, and one new chain", () => {
  const prior = {
    Tron: 1,
    Ethereum: 2,
    Solana: 3,
    Base: 4,
    Polygon: 5,
    "BNB Chain": 6,
    Robinhood: 7,
    "Hyperliquid L1": 8,
    Arbitrum: 9,
    Avalanche: 10,
  };
  const names = [
    "Tron",
    "Ethereum",
    "Base",
    "BNB Chain",
    "Polygon",
    "Solana",
    "Hyperliquid L1",
    "Robinhood",
    "Arbitrum",
    "Avalanche",
  ];
  const rows = names.map((name, index) => ({
    rank: index + 1,
    name,
    rankChange: rankChange(name, index + 1, prior),
  }));
  const november = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 34_740_000,
    previousTotal: 46_850_000,
    rows,
  }, handles.createChainMention());
  assert.equal(
    november,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Tron (@trondao) stayed on top, while Base (@base) climbed to #3 and BNB Chain (@BNBCHAIN) rose to #4.",
  );
  assert.doesNotMatch(november, /Hyperliquid|Robinhood|Solana|Bitcoin/);
  assert.equal(november.match(/@/g).length, 3);

  const withEntrant = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 34_740_000,
    previousTotal: 46_850_000,
    rows: rows.map((row) => (row.rank === 9 ? { ...row, name: "Sui", rankChange: { kind: "new" } } : row)),
  }, handles.createChainMention());
  assert.equal(
    withEntrant,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Tron stayed on top, while Base (@base) climbed to #3 and BNB Chain (@BNBCHAIN) rose to #4, and Sui (@SuiNetwork) entered the top 10 at #9.",
  );
  assert.doesNotMatch(withEntrant, /Tron \(@/);
  assert.equal(withEntrant.match(/@/g).length, 3);

  const entrantOnly = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 50_000_000,
    previousTotal: 40_000_000,
    rows: [
      { rank: 1, name: "Tron", rankChange: null },
      { rank: 9, name: "Sui", rankChange: { kind: "new" } },
    ],
  }, handles.createChainMention());
  assert.equal(
    entrantOnly,
    "Blockchains generated $50.0 million in revenue in November, up 25% from October. Tron stayed on top, while Sui (@SuiNetwork) entered the top 10 at #9.",
  );

  const unchanged = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 40_000_000,
    previousTotal: 40_000_000,
    rows: [{ rank: 1, name: "Tron", rankChange: null }],
  }, handles.createChainMention());
  assert.equal(
    unchanged,
    "Blockchains generated $40.0 million in revenue in November, unchanged from October. Tron (@trondao) stayed on top, and the top 10 remained unchanged.",
  );

  const newLeader = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 34_740_000,
    previousTotal: 46_850_000,
    rows: [
      { rank: 1, name: "Ethereum", rankChange: { kind: "up", places: 1 } },
      { rank: 3, name: "Robinhood", rankChange: { kind: "up", places: 4 } },
    ],
  }, handles.createChainMention());
  assert.equal(
    newLeader,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Ethereum (@ethereum) took the top spot, while Robinhood climbed to #3.",
  );
  assert.doesNotMatch(newLeader, /Robinhood Chain|climbed to #1|Robinhood \(@/);

  const freshLeader = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 34_740_000,
    previousTotal: 46_850_000,
    rows: [
      { rank: 1, name: "Sui", rankChange: { kind: "new" } },
      { rank: 9, name: "Aptos", rankChange: { kind: "new" } },
    ],
  }, handles.createChainMention());
  assert.equal(
    freshLeader,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Sui (@SuiNetwork) took the top spot.",
  );

  const higherNew = caption.buildChainRevenueMonthlyCaption({
    start: "2026-11-01",
    total: 34_740_000,
    previousTotal: 46_850_000,
    rows: [
      { rank: 1, name: "Tron", rankChange: null },
      { rank: 5, name: "Sui", rankChange: { kind: "new" } },
      { rank: 9, name: "Aptos", rankChange: { kind: "new" } },
    ],
  }, handles.createChainMention());
  assert.equal(
    higherNew,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Tron stayed on top, while Sui (@SuiNetwork) entered the top 10 at #5.",
  );
  assert.doesNotMatch(higherNew, /Aptos/);
});

test("monthly tags skip Bitcoin, plain names, and anything past the tag budget", () => {
  assert.equal(handles.CHAIN_X_HANDLE_LIMIT, 3);
  const base = {
    start: "2026-11-01",
    total: 34_740_000,
    previousTotal: 46_850_000,
  };
  const bitcoinRiser = caption.buildChainRevenueMonthlyCaption({
    ...base,
    rows: [
      { rank: 1, name: "Tron", rankChange: null },
      { rank: 2, name: "Bitcoin", rankChange: { kind: "up", places: 3 } },
      { rank: 4, name: "Base", rankChange: { kind: "up", places: 1 } },
    ],
  }, handles.createChainMention());
  assert.equal(
    bitcoinRiser,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Tron (@trondao) stayed on top, while Bitcoin climbed to #2 and Base (@base) rose to #4.",
  );
  assert.doesNotMatch(bitcoinRiser, /@bitcoin|@Bitcoin/i);

  const bitcoinEntrant = caption.buildChainRevenueMonthlyCaption({
    ...base,
    rows: [
      { rank: 1, name: "Tron", rankChange: null },
      { rank: 3, name: "Base", rankChange: { kind: "up", places: 2 } },
      { rank: 9, name: "Bitcoin", rankChange: { kind: "new" } },
    ],
  }, handles.createChainMention());
  assert.equal(
    bitcoinEntrant,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Tron stayed on top, while Base (@base) climbed to #3, and Bitcoin entered the top 10 at #9.",
  );
  assert.doesNotMatch(bitcoinEntrant, /@bitcoin|@Bitcoin|Tron \(@/i);

  const newLeaderAndEntrant = caption.buildChainRevenueMonthlyCaption({
    ...base,
    rows: [
      { rank: 1, name: "Ethereum", rankChange: { kind: "up", places: 1 } },
      { rank: 3, name: "Base", rankChange: { kind: "up", places: 2 } },
      { rank: 9, name: "Sui", rankChange: { kind: "new" } },
    ],
  }, handles.createChainMention());
  assert.equal(
    newLeaderAndEntrant,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Ethereum took the top spot, while Base (@base) climbed to #3, and Sui (@SuiNetwork) entered the top 10 at #9.",
  );
  assert.doesNotMatch(newLeaderAndEntrant, /Ethereum \(@/);

  const tight = caption.buildChainRevenueMonthlyCaption({
    ...base,
    rows: [
      { rank: 1, name: "Tron", rankChange: null },
      { rank: 3, name: "Base", rankChange: { kind: "up", places: 1 } },
      { rank: 4, name: "BNB Chain", rankChange: { kind: "up", places: 2 } },
    ],
  }, handles.createChainMention(2));
  assert.equal(
    tight,
    "Blockchains generated $34.7 million in revenue in November, down 26% from October. Tron (@trondao) stayed on top, while Base (@base) climbed to #3 and BNB Chain rose to #4.",
  );
  assert.equal(tight.match(/@/g).length, 2);
});

test("period share gate skips an incomplete or already shared period", () => {
  const complete = { start: "2026-11-09", end: "2026-11-15", complete: true, dates: [], message: "ok" };
  const base = { assessment: complete, expectedStart: "2026-11-09", label: "week" };
  assert.equal(decideChainRevenuePeriodShare({ ...base, dryRun: false, posts: [] }).proceed, true);

  const partial = decideChainRevenuePeriodShare({
    ...base,
    assessment: { ...complete, complete: false, message: "missing a day" },
    dryRun: false,
    posts: [],
  });
  assert.equal(partial.reason, "incomplete");

  const live = [{ date: "2026-11-09", mode: "live" }];
  assert.equal(decideChainRevenuePeriodShare({ ...base, dryRun: false, posts: live }).reason, "already_posted");
  const dry = [{ date: "2026-11-09", mode: "dry-run" }];
  assert.equal(decideChainRevenuePeriodShare({ ...base, dryRun: true, posts: dry }).reason, "already_posted");
  assert.equal(decideChainRevenuePeriodShare({ ...base, dryRun: false, posts: dry }).proceed, true);
});

test("weekly posts when the week is complete and the daily posted-state is empty or missing", () => {
  const complete = { start: "2026-11-16", end: "2026-11-22", complete: true, dates: [], message: "ok" };
  const base = {
    assessment: complete,
    expectedStart: "2026-11-16",
    dryRun: false,
    posts: [],
    label: "week",
    now: new Date("2026-11-23T13:30:00.000Z"),
  };

  for (const dailyPosts of [undefined, null, []]) {
    const decision = decideChainRevenuePeriodShare({ ...base, dailyPosts });
    assert.equal(decision.proceed, true);
    assert.equal(decision.reason, null);
    assert.equal(decision.date, "2026-11-16");
  }

  const justPosted = decideChainRevenuePeriodShare({
    ...base,
    dailyPosts: [{ date: "2026-11-22", mode: "live", at: "2026-11-23T13:29:00.000Z" }],
  });
  assert.equal(justPosted.proceed, true);

  const month = decideChainRevenuePeriodShare({
    assessment: { start: "2026-10-01", end: "2026-10-31", complete: true, dates: [], message: "ok" },
    expectedStart: "2026-10-01",
    dryRun: false,
    posts: [],
    label: "month",
  });
  assert.equal(month.proceed, true);
  assert.equal(month.date, "2026-10-01");
});

test("weekly and monthly workflows, pages, and scripts are wired", async () => {
  const [weekly, monthly, script, registry, snapshots, page, pkg] = await Promise.all([
    read("../.github/workflows/x-chain-revenue-weekly.yml"),
    read("../.github/workflows/x-chain-revenue-monthly.yml"),
    read("../scripts/x-chain-revenue-period.mjs"),
    read("../lib/onchain/registry.ts"),
    read("../lib/onchain/snapshots.ts"),
    read("../app/onchain/[slug]/page.tsx"),
    read("../package.json"),
  ]);
  for (const workflow of [weekly, monthly]) {
    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /default: true/);
    assert.match(workflow, /inputs\.dry_run/);
    assert.match(workflow, /vars\.X_DRY_RUN/);
    assert.match(workflow, /posted-state\.json/);
    assert.match(workflow, /not enabled/);
  }
  assert.match(weekly, /cron: "30 13 \* \* 1"/);
  assert.match(weekly, /cron: "30 16 \* \* 1"/);
  assert.match(weekly, /\*\/30 16-23 \* \* 1/);
  assert.match(monthly, /cron: "30 13 1-5 \* \*"/);
  assert.match(monthly, /cron: "30 16 1-5 \* \*"/);
  assert.match(monthly, /\*\/30 16-23 1-5 \* \*/);
  assert.match(script, /X_DRY_RUN \?\? "true"/);
  assert.match(script, /assessChainRevenuePeriod/);
  assert.match(script, /decideChainRevenuePeriodShare/);
  assert.match(script, /recordShare/);
  assert.doesNotMatch(script, /ensureShareTimestamps|X_CHAIN_REVENUE_DAILY_POST_STATE|dailyPosts|dailyPostedAt/);
  assert.doesNotMatch(weekly, /Restore the daily post state|chain-revenue-daily|60 minutes/);
  assert.doesNotMatch(monthly, /chain-revenue-daily|daily posted-state|60 minutes/);
  assert.match(registry, /slug:'chain-revenue-weekly'/);
  assert.match(registry, /slug:'chain-revenue-monthly'/);
  assert.match(snapshots, /case "chain-revenue-weekly"/);
  assert.match(snapshots, /case "chain-revenue-monthly"/);
  assert.match(snapshots, /titleBadge = kind === "weekly" \? "7D" : "1M"/);
  assert.match(page, /chain-revenue-weekly/);
  assert.match(page, /chain-revenue-monthly/);
  assert.match(pkg, /"x:chain-revenue-weekly": "node scripts\/x-chain-revenue-period\.mjs weekly"/);
  assert.match(pkg, /"x:chain-revenue-monthly": "node scripts\/x-chain-revenue-period\.mjs monthly"/);
  assert.match(snapshots, /previousTotal/);
  assert.match(script, /previousTotal/);
  assert.match(script, /buildChainRevenueMonthlyCaption/);
  assert.match(script, /createChainMention\(\)/);
  const weeklyCaption = script.slice(script.indexOf("weekly:"), script.indexOf("monthly:"));
  assert.doesNotMatch(weeklyCaption, /createChainMention/);
  const route = await read("../app/api/x/publish-chain-revenue-monthly/route.ts");
  assert.match(route, /previousTotal/);
  assert.match(route, /rankChange/);
  assert.match(route, /createChainMention\(\)/);
});
