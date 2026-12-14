import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const chartShell = await readFile(
  new URL("../components/onchain/ChartShell.tsx", import.meta.url),
  "utf8",
);
const etfFlowboard = await readFile(
  new URL("../components/onchain/templates/EtfFlowboard.tsx", import.meta.url),
  "utf8",
);
const shareCard = await readFile(
  new URL("../components/ShareCard.tsx", import.meta.url),
  "utf8",
);
const snapshots = await readFile(
  new URL("../lib/onchain/snapshots.ts", import.meta.url),
  "utf8",
);

async function importSnapshotBuilders() {
  let source = await readFile(
    new URL("../lib/onchain/snapshots.ts", import.meta.url),
    "utf8",
  );
  source = source
    .replace(
      /import \{ datasetRegistry \} from ["']\.\/registry["'];/,
      "const datasetRegistry = [];",
    )
    .replace(/import type \{[\s\S]*?\} from ["']\.\/types["'];/, "")
    .replace(
      /import \{[\s\S]*?formatCompactUsd[\s\S]*?\} from ["']\.\.\/formatters["'];/,
      () => "const formatCompactUsd = (value)=>{ const n = Math.abs(Number(value) || 0); if (n >= 1e9) return `$${Number((n/1e9).toFixed(1))}B`; if (n >= 1e6) return `$${Number((n/1e6).toFixed(1))}M`; return `$${n}`; }; const formatSignedPercent = (value)=>`${Number(value) >= 0 ? '+' : ''}${value}%`; const formatSignedUsd = (value)=>`${Number(value) >= 0 ? '+' : '-'}${formatCompactUsd(value)}`; const formatFlowOneDecimal = (value)=>{ if (value == null || !Number.isFinite(Number(value))) return 'N/A'; const n = Number(value); const sign = n < 0 ? '-' : '+'; const abs = Math.abs(n); const compact = (divisor, suffix) => `${sign}$${(abs / divisor).toFixed(1)}${suffix}`; if (abs >= 1e12) return compact(1e12, 'T'); if (abs >= 1e9) return compact(1e9, 'B'); if (abs >= 1e6) return compact(1e6, 'M'); if (abs >= 1e3) return compact(1e3, 'K'); return `${sign}$${abs.toFixed(1)}`; }; const formatFlowCardAmount = (value)=>{ if (value == null || !Number.isFinite(Number(value))) return 'N/A'; const n = Number(value); const sign = n < 0 ? '-' : '+'; const abs = Math.abs(n); if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`; if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`; if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`; if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`; return `${sign}$${abs.toFixed(1)}`; }; const formatFlowWholeMillions = (value)=>{ if (value == null || !Number.isFinite(Number(value))) return 'N/A'; const n = Number(value); const sign = n < 0 ? '-' : '+'; const abs = Math.abs(n); if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`; return `${sign}$${Math.round(abs / 1e6)}M`; };",
    )
    .replace(
      /import \{[\s\S]*?cumulative_sum[\s\S]*?\} from ["']\.\.\/metrics["'];/,
      "const cumulative_sum = (values)=>values.reduce((out,value,index)=>(out.push((out[index-1] || 0) + value), out), []); const rolling_20d = (values)=>values.slice(-20).reduce((a,b)=>a+b,0); const streak_count = (values)=>values.length; const long_short_imbalance = ()=>null; const marketShares = ()=>[]; const safeChangePct = ()=>null; const supply_pressure_score = ()=>null;",
    )
    .replace(
      /import \{[\s\S]*?fetchChainRevenue[\s\S]*?\} from ["']\.\/sources\/defillama["'];/,
      "const fetchChainRevenue = async()=>({ok:false}); const fetchStablecoinSupplyByChain = async()=>({ok:false}); const fetchDexVolumeByChain = async()=>({ok:false}); const fetchProtocolRevenue = async()=>({ok:false}); const fetchDexProtocols = async()=>({ok:false}); const fetchPerpProtocols = async()=>({ok:false}); const fetchCexTransparency = async()=>({ok:false});",
    )
    .replace(
      /import \{[\s\S]*?fetchBtcEtfFlows[\s\S]*?\} from ["']\.\/sources\/farside["'];/,
      "const fetchBtcEtfFlows = async()=>({ok:false}); const fetchEthEtfFlows = async()=>({ok:false});",
    )
    .replace(
      /import \{ fetchStablecoinNetTransfersLatest \} from ["']\.\/sources\/dune["'];/,
      "const fetchStablecoinNetTransfersLatest = async()=>({ok:false});",
    )
    .replace(
      /import \{ largeHolderMissingConfig \} from ["']\.\/sources\/etherscan["'];/,
      "const largeHolderMissingConfig = ()=>[];",
    )
    .replace(
      /import \{ whaleTransferMissingConfig \} from ["']\.\/sources\/whaleAlert["'];/,
      "const whaleTransferMissingConfig = ()=>[];",
    )
    .replace(
      /import \{ buildWeeklyPanels \} from ["']\.\/btcEthEtfWeek["'];/,
      "const buildWeeklyPanels = () => { throw new Error('weekly panel builder is not loaded in this fixture'); };",
    )
    .replace(
      /import \{ buildMonthlyPanels \} from ["']\.\/btcEthEtfMonth["'];/,
      "const buildMonthlyPanels = () => { throw new Error('monthly panel builder is not loaded in this fixture'); };",
    )
    .replace(
      /import \{[\s\S]*?loadLatestChartSnapshot[\s\S]*?\} from ["']\.\/storage["'];/,
      "const loadLatestChartSnapshot = async()=>null; const markSnapshotStale = (snapshot)=>snapshot; const saveChartSnapshot = async()=>{}; const sourceRun = async()=>{};",
    );
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  assert.doesNotMatch(
    js,
    /from [\"']\.{1,2}\//,
    "snapshot builder fixture must be self-contained before importing",
  );
  const tempDir = await mkdtemp(join(tmpdir(), "btc-etf-snapshot-builders-"));
  const modulePath = join(tempDir, "snapshots.mjs");
  await writeFile(modulePath, js, "utf8");
  return import(pathToFileURL(modulePath).href);
}

const snapshotBuilders = await importSnapshotBuilders();

async function loadCombinedCaption() {
  const source = await readFile(
    new URL("../lib/onchain/btcEthEtfCaption.ts", import.meta.url),
    "utf8",
  );
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const dir = await mkdtemp(join(tmpdir(), "btc-eth-etf-caption-"));
  const file = join(dir, "caption.mjs");
  await writeFile(file, js);
  return import(pathToFileURL(file).href);
}
const btcDataset = {
  id: "btc-etf-flowboard",
  slug: "btc-etf-flowboard",
  name: "BTC ETF Flowboard",
  description: "BTC ETF flows",
  category: "capital-flows",
  status: "active",
  requiredEnv: [],
  primarySource: "farside",
  sourceLabel: "Source: Farside Investors + Binance",
  chartTemplates: ["etf_flowboard"],
};
const latestFixtureDate = "2026-06-08";
const latestFixtureLabel = "JUN 8 NET OUTFLOW";
const btcFlowResult = {
  url: "https://farside.co.uk/bitcoin-etf-flow-all-data/",
  data: {
    warnings: [],
    rows: [
      ["2026-06-04", 10_000_000, [["BlackRock", "IBIT", 10_000_000]]],
      ["2026-06-05", -20_000_000, [["BlackRock", "IBIT", -20_000_000]]],
      ["2026-06-06", 40_000_000, [["BlackRock", "IBIT", 35_000_000], ["Fidelity", "FBTC", 5_000_000]]],
      [
        "2026-06-07",
        53_961_400_000,
        [["Historical completed rows", "HIST", 53_961_400_000]],
      ],
      [
        latestFixtureDate,
        -91_400_000,
        [
          ["BlackRock", "IBIT", -232_900_000],
          ["ARK 21Shares", "ARKB", 63_100_000],
          ["Fidelity", "FBTC", 59_400_000],
          ["Bitwise", "BITB", 14_100_000],
          ["MSBT", "MSBT", 4_900_000],
        ],
      ],
    ].flatMap(([date, total, issuers]) => [
      {
        date,
        asset: "BTC",
        issuer: "Total",
        ticker: "Total",
        flowUsd: total,
        isTotal: true,
        rawValue: String(total),
      },
      ...issuers.map(([issuer, ticker, flowUsd]) => ({
        date,
        asset: "BTC",
        issuer,
        ticker,
        flowUsd,
        isTotal: false,
        rawValue: String(flowUsd),
      })),
    ]),
  },
};

function functionBlock(name) {
  const start = snapshots.indexOf(`export function ${name}`);
  assert.notEqual(start, -1, `${name} exists`);
  const candidates = ["\nexport function ", "\nasync function "]
    .map((marker) => snapshots.indexOf(marker, start + 1))
    .filter((index) => index !== -1);
  const next = candidates.length ? Math.min(...candidates) : -1;
  return snapshots.slice(start, next === -1 ? snapshots.length : next);
}

const dailyBlock = functionBlock("buildBtcEtfDailyCard");
const weeklyBlock = functionBlock("buildBtcEtfWeeklyCard");
const monthlyBlock = functionBlock("buildBtcEtfMonthlyIssuerCard");

test("BTC ETF page uses one fixed export PNG button without a visible format dropdown", () => {
  assert.match(chartShell, /datasetSlug === ["']btc-etf-flowboard["']/);
  assert.match(
    chartShell,
    /singleFormat \? null : \([\s\S]*<ExportFormatSelector/,
  );
  assert.match(chartShell, /<ExportButton onClick=\{onExport\}/);
  assert.match(chartShell, /defaultExportFormat/);
});

test("BTC ETF visual avoids tooltip artifacts, scroll classes, and horizontal overflow patterns", () => {
  assert.equal(/<Tooltip\b/.test(etfFlowboard), false);
  assert.equal(
    /overflow-(x-|y-)?auto|overflow-scroll/.test(etfFlowboard),
    false,
  );
  assert.equal(/<Tooltip\b/.test(shareCard), false);
  assert.equal(/overflow-(x-|y-)?auto|overflow-scroll/.test(shareCard), false);
  assert.match(chartShell, /overflow-x-hidden/);
  assert.match(chartShell, /max-w-full overflow-hidden/);
});

test("Daily BTC ETF snapshot is latest-completed-day first with largest-driver and cumulative support", () => {
  assert.match(
    snapshots,
    /dateNetFlowLabel\(summary\.latestCompletedDate, summary\.latest\.flowUsd\)/,
  );
  assert.doesNotMatch(dailyBlock, /Latest Net Flow|Today|Latest completed row/);
  assert.match(
    dailyBlock,
    /Latest capital movement across US spot Bitcoin ETFs\./,
  );
  assert.match(dailyBlock, /directionalIssuerDriver/);
  assert.match(dailyBlock, /driverMetric\(driver\)/);
  assert.match(dailyBlock, /["\']Cumulative Net Flow["\']/);
  assert.doesNotMatch(dailyBlock, /5D Flow|20D Flow|Cumulative Flow/);
  assert.match(dailyBlock, /bars:[\s\S]*\[\]/);
  assert.match(dailyBlock, /lines:[\s\S]*\[\]/);
  assert.match(
    dailyBlock,
    /getTopIssuerContributors\(summary\.issuerLatest, 5\)/,
  );
  assert.match(dailyBlock, /No issuer posted inflows\./);
  assert.doesNotMatch(dailyBlock, /Issuer inflow detail is pending/);
  assert.match(etfFlowboard, /metrics\.slice\(1, 3\)/);
  assert.match(etfFlowboard, /LATEST ISSUER FLOWS/);
  assert.match(etfFlowboard, /btc-logo-treatment/);
  assert.match(
    etfFlowboard,
    /data-logo-mode="site-asset-premium-circular-coin"/,
  );
  assert.match(etfFlowboard, /data-logo-shape="official-btc-medallion"/);
  assert.match(etfFlowboard, /data-logo-mandatory="true"/);
  assert.match(etfFlowboard, /BTC_LOGO_SRC = "\/logos\/bitcoin.svg"/);
  assert.match(etfFlowboard, /BtcCanvasWatermarks/);
  assert.match(etfFlowboard, /h-\[240px\] w-\[240px\]/);
  assert.match(etfFlowboard, /#f7931a/);
  assert.match(etfFlowboard, /bg-\[#f5f8fb\]|bg-white\/78/);
  assert.match(shareCard, /data-logo-mode="site-asset-premium-circular-coin"/);
  assert.match(shareCard, /data-logo-shape="official-btc-medallion"/);
  assert.match(shareCard, /data-logo-mandatory="true"/);
  assert.match(shareCard, /src="\/logos\/bitcoin.svg"/);
  assert.match(shareCard, /!daily \? \(/);
  assert.doesNotMatch(
    etfFlowboard,
    /data-logo-shape="warm-rounded-side-panel"/,
  );
  assert.doesNotMatch(shareCard, /data-logo-shape="warm-rounded-side-panel"/);
  assert.match(shareCard, /\{!daily \? \([\s\S]*Learn note:[\s\S]*\) : null\}/);
  assert.doesNotMatch(
    etfFlowboard,
    /BtcLogoMark|>BTC<|rounded-full[\s\S]{0,120}btc-logo-treatment|btc-logo-treatment[\s\S]{0,120}rounded-full/,
  );
  assert.doesNotMatch(
    shareCard,
    /BtcLogoMark|>BTC<|rounded-full[\s\S]{0,120}btc-logo-treatment|btc-logo-treatment[\s\S]{0,120}rounded-full/,
  );
  assert.doesNotMatch(
    etfFlowboard,
    /5-day context|Top issuer contributors|Latest completed row/,
  );
});

test("Weekly BTC ETF snapshot elevates weekly net flow and renders signed zero-baseline bars", () => {
  assert.match(
    weeklyBlock,
    /const weekDays = getLatestCompletedBtcEtfDays\(flowResult\.data\.rows, 5\)/,
  );
  assert.match(weeklyBlock, /const issuers = allIssuers\.slice\(0,\s*5\)/);
  assert.match(
    weeklyBlock,
    /weeklyPrimaryMetricParts:[\s\S]*periodLabel: ["\']WEEKLY["\'][\s\S]*metricLabel: ["\']NET FLOW["\']/,
  );
  assert.match(weeklyBlock, /valueLabel:[\s\S]*formatSignedUsd/);
  assert.match(weeklyBlock, /magnitude:[\s\S]*Math\.abs/);
  assert.match(weeklyBlock, /isLargest:/);
  assert.match(weeklyBlock, /sign:[\s\S]*Number/);
  assert.match(weeklyBlock, /["\']Since Launch["\']/);
  assert.doesNotMatch(
    weeklyBlock,
    /Latest completed row|Last five completed sessions|Cumulative Flow/,
  );
  assert.doesNotMatch(
    weeklyBlock,
    /Best Inflow Day|Worst Outflow Day|Top Issuer This Week/,
  );
  assert.match(etfFlowboard, /Last 5 Days/);
  assert.match(etfFlowboard, /data-chart="signed-zero-baseline"/);
  assert.match(etfFlowboard, /data-scale-mode="signed-symmetric"/);
  assert.match(etfFlowboard, /data-bar-direction="positive-up-negative-down"/);
  assert.match(etfFlowboard, /valueToY/);
  assert.match(
    etfFlowboard,
    /data-hero-label-primary=\{hero(?:Parts|Label)\.periodLabel\}/,
  );
  assert.match(
    etfFlowboard,
    /data-hero-label-secondary=\{hero(?:Parts|Label)\.metricLabel\}/,
  );
  assert.match(etfFlowboard, /Math\.max\(monthly \? 22 : 42, rawHeight\)/);
  assert.match(etfFlowboard, /width = monthly \? 860 : 760/);
  assert.match(etfFlowboard, /height = monthly \? 430 : 360/);
  assert.match(etfFlowboard, /monthly \? 24 : 100/);
  assert.match(
    etfFlowboard,
    /data-label-size=\{[\s\S]*monthly \? "x-readable-key-plus" : "x-readable-daily-plus"[\s\S]*\}/,
  );
  assert.match(etfFlowboard, /monthly \? "text-\[22px\]" : "text-\[23px\]"/);
  assert.match(etfFlowboard, /data-metric-row="compact"/);
  assert.match(etfFlowboard, /data-metric-row-variant="monthly-equal"/);
  assert.match(etfFlowboard, /data-metric-row-variant="weekly-equal"/);
  assert.match(etfFlowboard, /watermark=\{index === 0\}/);
  assert.match(etfFlowboard, /<BtcLogoWatermark compact \/>/);
  assert.match(etfFlowboard, /bg-white\/76/);
  assert.match(etfFlowboard, /Top Issuer Flows|LATEST ISSUER FLOWS/);
  assert.doesNotMatch(etfFlowboard, /bg-zinc-950/);
});

test("Monthly BTC ETF card is an MTD flow report with compact issuer summary", () => {
  assert.match(monthlyBlock, /BTC ETF Monthly Flow Report/);
  assert.match(
    monthlyBlock,
    /Month-to-date capital movement across US spot Bitcoin ETFs\./,
  );
  assert.match(monthlyBlock, /const issuers = allIssuers\.slice\(0,\s*5\)/);
  assert.match(monthlyBlock, /bars:[\s\S]*monthDays\.map/);
  assert.match(monthlyBlock, /lines:[\s\S]*\[\]/);
  assert.match(
    monthlyBlock,
    /monthlyVisual:[\s\S]*["\']mtd_signed_daily_flow_chart["\']/,
  );
  assert.match(monthlyBlock, /Largest Inflow Day|Smallest Outflow/);
  assert.match(monthlyBlock, /Largest Outflow Day/);
  assert.match(monthlyBlock, /latestCompletedDay/);
  assert.match(monthlyBlock, /["\']Since Launch["\']/);
  assert.doesNotMatch(
    monthlyBlock,
    /Cumulative Flow|Current month-to-date Bitcoin ETF issuer flows using completed Farside rows|issuer_leaderboard/,
  );
  assert.match(etfFlowboard, /This Month/);
  assert.match(etfFlowboard, /row\.showLabel/);
  assert.match(etfFlowboard, /showLabel = !monthly \|\| row\.showLabel/);
  assert.match(etfFlowboard, /labelPositions/);
  assert.match(etfFlowboard, /previousX \+ 142/);
  assert.match(etfFlowboard, /monthly \? "text-\[22px\]" : "text-\[23px\]"/);
  assert.match(etfFlowboard, /data-metric-row="compact"/);
  assert.match(etfFlowboard, /whitespace-nowrap/);
  assert.match(etfFlowboard, /Top Issuer Flows|LATEST ISSUER FLOWS/);
  assert.doesNotMatch(
    etfFlowboard,
    /Issuer Monthly Flows|Latest completed row/,
  );
});

test("BTC ETF snapshot builders emit semantic card contracts for public daily weekly and monthly views", () => {
  const daily = snapshotBuilders.buildBtcEtfDailyCard(
    btcDataset,
    "daily",
    btcFlowResult,
  );
  assert.equal(daily.sourceLabel, "Farside");
  assert.equal(daily.subtitle.includes("Farside"), false);
  assert.deepEqual(
    daily.headlineMetrics.map((metric) => metric.label),
    [latestFixtureLabel, "Largest Outflow", "Cumulative Net Flow"],
  );
  assert.equal(daily.headlineMetrics[0].metricLabel, "NET OUTFLOW");
  assert.equal(
    daily.headlineMetrics[0].periodLabel,
    latestFixtureLabel.replace(/ NET OUTFLOW$/, ""),
  );
  assert.equal(daily.headlineMetrics[1].formattedValue, "IBIT -$232.9M");
  assert.equal(daily.headlineMetrics[2].formattedValue, "+$53.9B");
  assert.equal(daily.headlineMetrics[0].formattedValue, "-$91.4M");
  assert.equal(daily.series.lines.length, 0);
  assert.equal(daily.series.bars.length, 0);
  assert.ok(daily.series.tables.length <= 5);
  assert.equal(
    daily.series.tables.some((row) => Number(row.value) === 0),
    false,
  );
  assert.equal(JSON.stringify(daily).includes("Cumulative Flow"), false);
  assert.equal(JSON.stringify(daily).includes("5D Flow"), false);
  assert.equal(JSON.stringify(daily).includes("20D Flow"), false);
  assert.equal(
    JSON.stringify(daily.series.cards).includes("Issuer breadth"),
    false,
  );

  const weekly = snapshotBuilders.buildBtcEtfWeeklyCard(
    btcDataset,
    "weekly",
    btcFlowResult,
  );
  assert.equal(JSON.stringify(weekly).includes("WEEKLY NET"), false);
  assert.equal(JSON.stringify(weekly).includes("MONTHLY NET"), false);
  assert.equal(weekly.headlineMetrics[0].label, "Net Flow");
  assert.equal(weekly.headlineMetrics[0].periodLabel, "WEEKLY");
  assert.equal(weekly.headlineMetrics[0].metricLabel, "NET FLOW");
  assert.equal(weekly.headlineMetrics[1].label, "Largest Outflow");
  assert.equal(weekly.metadata.signedZeroBaseline, true);
  assert.ok(weekly.metadata.largestAbsoluteMoveDate);
  assert.equal(weekly.sourceLabel, "Farside");
  assert.ok(
    weekly.headlineMetrics.some((metric) => metric.label === "Since Launch"),
  );
  assert.equal(weekly.series.lines.length, 0);
  assert.equal(weekly.series.bars.length, 5);
  assert.ok(
    weekly.series.bars.some((bar) => bar.value < 0),
    "weekly outflows stay negative for zero-baseline rendering",
  );
  for (const bar of weekly.series.bars) {
    assert.equal(bar.magnitude, Math.abs(bar.value));
    assert.equal(bar.value < 0, bar.sign === "negative");
    assert.match(bar.valueLabel, /^[+-]/);
    assert.match(bar.sign, /^(positive|negative)$/);
  }
  assert.ok(weekly.series.tables.length <= 5);
  assert.equal(
    weekly.series.tables.some((row) => Number(row.value) === 0),
    false,
  );
  assert.equal(JSON.stringify(weekly).includes("Cumulative Flow"), false);
  assert.equal(
    JSON.stringify(weekly).includes("Last five completed sessions"),
    false,
  );

  const currentMonth = new Date().toISOString().slice(0, 7);
  const monthly = snapshotBuilders.buildBtcEtfMonthlyIssuerCard(
    btcDataset,
    "monthly",
    {
      ...btcFlowResult,
      data: {
        ...btcFlowResult.data,
        rows: btcFlowResult.data.rows.map((row) => ({
          ...row,
          date: String(row.date).replace(/^2026-06/, currentMonth),
        })),
      },
    },
  );
  assert.equal(JSON.stringify(monthly).includes("WEEKLY NET"), false);
  assert.equal(JSON.stringify(monthly).includes("MONTHLY NET"), false);
  assert.equal(monthly.title, "BTC ETF Monthly Flow Report");
  assert.equal(monthly.headlineMetrics[0].label, "Net Flow");
  assert.equal(monthly.headlineMetrics[0].periodLabel, "MONTHLY");
  assert.equal(monthly.headlineMetrics[0].metricLabel, "NET FLOW");
  assert.ok(
    ["Largest Inflow Day", "Smallest Outflow"].includes(
      monthly.headlineMetrics[1].label,
    ),
  );
  assert.equal(monthly.headlineMetrics[2].label, "Largest Outflow Day");
  assert.equal(monthly.metadata.monthlyVisual, "mtd_signed_daily_flow_chart");
  assert.equal(monthly.metadata.signedZeroBaseline, true);
  assert.equal(monthly.sourceLabel, "Farside");
  assert.ok(monthly.metadata.keyDays.largestInflowDay);
  assert.ok(monthly.metadata.keyDays.largestOutflowDay);
  assert.ok(monthly.metadata.keyDays.latestCompletedDay);
  assert.equal(monthly.series.bars.length, 5);
  assert.ok(
    monthly.series.bars.some((bar) => bar.value < 0),
    "monthly outflows stay negative for zero-baseline rendering",
  );
  assert.ok(monthly.series.bars.every((bar) => bar.valueLabel));
  assert.equal(monthly.series.lines.length, 0);
  assert.ok(
    monthly.series.bars.some((bar) => bar.value > 0),
    "monthly inflows stay positive for zero-baseline rendering",
  );
  assert.ok(monthly.series.bars.filter((bar) => bar.showLabel).length <= 3);
  assert.ok(
    monthly.headlineMetrics.some((metric) => metric.label === "Since Launch"),
  );
  assert.ok(monthly.series.tables.length <= 5);
  assert.equal(
    monthly.series.tables.some((row) => Number(row.value) === 0),
    false,
  );
  assert.equal(JSON.stringify(monthly).includes("Cumulative Flow"), false);
  assert.notEqual(monthly.metadata.monthlyVisual, "issuer_leaderboard");
});

function flowRows(asset, days) {
  return days.flatMap(([date, total, issuers]) => [
    {
      date,
      asset,
      issuer: "Total",
      ticker: "Total",
      flowUsd: total,
      isTotal: true,
      rawValue: String(total),
    },
    ...issuers.map(([issuer, ticker, flowUsd]) => ({
      date,
      asset,
      issuer,
      ticker,
      flowUsd,
      isTotal: false,
      rawValue: String(flowUsd),
    })),
  ]);
}

test("combined BTC and ETH daily card keeps one-decimal heroes, whole-million issuers, and two panels", async () => {
  const splitCard = await readFile(
    new URL("../components/share/SplitFlowboardCard.tsx", import.meta.url),
    "utf8",
  );
  const medallions = await readFile(
    new URL("../components/share/AssetMedallions.tsx", import.meta.url),
    "utf8",
  );
  const frame = await readFile(
    new URL("../components/share/ShareCardFrame.tsx", import.meta.url),
    "utf8",
  );
  assert.match(splitCard, /Capital Flows · BTC \+ ETH ETF/);
  assert.match(splitCard, /grid-cols-2/);
  assert.match(splitCard, /data-chip="prior-day"/);
  assert.match(splitCard, /bg-\[#e8eaee\]/);
  assert.match(splitCard, /bg-\[#f5f6f8\]/);
  assert.match(splitCard, /border-\[#cfd4dc\]/);
  assert.match(splitCard, /IssuerFlowRow/);
  assert.doesNotMatch(splitCard, /px-2 py-1\.5/);
  assert.doesNotMatch(splitCard, /data-chip="largest"/);
  assert.doesNotMatch(splitCard, />Largest</);
  assert.match(splitCard, /data-chip="cumulative"/);
  assert.match(splitCard, /Cumulative/);
  assert.match(splitCard, /Math\.abs\(Number\(b\.value\) \|\| 0\) - Math\.abs\(Number\(a\.value\) \|\| 0\)/);
  assert.doesNotMatch(splitCard, /Math\.abs\(value\) \/ maxAbs/);
  const issuerRow = await readFile(
    new URL("../components/share/IssuerFlowRow.tsx", import.meta.url),
    "utf8",
  );
  assert.match(issuerRow, /text-\[22px\]/);
  assert.match(issuerRow, /issuerBarPercent/);
  assert.match(issuerRow, /data-issuer-flow=/);
  assert.match(issuerRow, /data-issuer-bar="proportional"/);
  assert.match(issuerRow, /data-issuer-ticker/);
  assert.match(issuerRow, /grid-cols-\[4\.25rem_minmax\(0,1fr\)\]/);
  assert.match(issuerRow, /lg:grid-cols-\[5\.125rem_minmax\(0,1fr\)\]/);
  assert.match(medallions, /data-logo-mode="classic-tilted-bitcoin"/);
  assert.match(medallions, /data-logo-shape="single-orange-circle"/);
  assert.match(medallions, /data-logo-ring="none"/);
  assert.match(medallions, /#F7931A/);
  assert.match(medallions, /#627EEA/);
  assert.equal((medallions.match(/<circle /g) || []).length, 2);
  assert.doesNotMatch(medallions, />₿<|>BTC</);
  assert.match(frame, /id="share-card"/);
  assert.match(frame, /data-card-watermark/);
  assert.match(frame, /farside-wordmark-grey/);
  assert.doesNotMatch(frame, /shareFooterCredit/);
  assert.match(frame, /Updated:/);
  assert.match(frame, /formatShareUpdated/);
  assert.match(frame, /\{brand\.shortName\}/);
  assert.doesNotMatch(frame, /bitcoin\.svg|card-grid-bg/);
  assert.match(snapshots, /export function buildBtcEthEtfDailyCard/);
  assert.match(snapshots, /fetchBtcEtfFlows\(\)[\s\S]*fetchEthEtfFlows\(\)/);
  assert.match(snapshots, /priorDay/);
  assert.match(snapshots, /PRIOR DAY/);

  const dataset = {
    ...btcDataset,
    id: "btc-eth-etf-daily-flowboard",
    slug: "btc-eth-etf-daily-flowboard",
    name: "ETF Daily Flowboard",
    sourceLabel: "Farside",
    chartTemplates: ["split_flowboard"],
  };
  const card = snapshotBuilders.buildBtcEthEtfDailyCard(
    dataset,
    "daily",
    {
      url: "https://farside.co.uk/btc/",
      data: {
        warnings: [],
        rows: flowRows("BTC", [
          ["2026-10-29", 57_643_200_000, [["BlackRock", "IBIT", 57_643_200_000]]],
          [
            "2026-10-30",
            -643_200_000,
            [
              ["BlackRock", "IBIT", -233_400_000],
              ["Fidelity", "FBTC", -201_000_000],
              ["ARK 21Shares", "ARKB", -130_000_000],
              ["Bitwise", "BITB", -25_000_000],
            ],
          ],
        ]),
      },
    },
    {
      url: "https://farside.co.uk/eth/",
      data: {
        warnings: [],
        rows: flowRows("ETH", [
          ["2026-10-29", 12_189_400_000, [["BlackRock", "ETHA", 12_189_400_000]]],
          [
            "2026-10-30",
            -89_400_000,
            [
              ["BlackRock", "ETHA", -41_000_000],
              ["Fidelity", "FETH", -25_000_000],
              ["21Shares", "CETH", -15_000_000],
              ["Bitwise", "ETHW", -8_000_000],
            ],
          ],
        ]),
      },
    },
  );

  assert.equal(card.title, "ETF Daily Flowboard");
  assert.equal(
    card.subtitle,
    "Latest capital movement across US spot Bitcoin and Ethereum ETFs.",
  );
  assert.equal(card.sourceLabel, "Farside");
  assert.equal(card.metadata.layout, "btc-eth-split");
  assert.equal(card.metadata.chartType, "split_flowboard");
  assert.equal(card.series.cards.length, 2);
  assert.deepEqual(
    card.series.cards.map((panel) => panel.asset),
    ["BTC", "ETH"],
  );
  assert.equal(card.series.cards[0].formattedNet, "-$643.2M");
  assert.equal(card.series.cards[0].metricLabel, "NET OUTFLOW");
  assert.equal(card.series.cards[0].periodLabel, "OCT 30");
  assert.equal(card.series.cards[0].largest.formattedValue, "-$233M");
  assert.equal(card.series.cards[0].priorDay.label, "PRIOR DAY · OCT 29");
  assert.equal(card.series.cards[0].priorDay.formattedValue, "+$57.64B");
  assert.equal(card.series.cards[0].priorDay.value, 57_643_200_000);
  assert.equal(card.series.cards[0].formattedCumulative, "+$57.00B");
  assert.deepEqual(
    card.series.cards[0].issuers.map((row) => [row.ticker, row.formattedValue]),
    [
      ["IBIT", "-$233M"],
      ["FBTC", "-$201M"],
      ["ARKB", "-$130M"],
    ],
  );
  assert.equal(card.series.cards[1].formattedNet, "-$89.4M");
  assert.equal(card.series.cards[1].largest.ticker, "ETHA");
  assert.equal(card.series.cards[1].largest.formattedValue, "-$41M");
  assert.equal(card.series.cards[1].priorDay.label, "PRIOR DAY · OCT 29");
  assert.equal(card.series.cards[1].priorDay.formattedValue, "+$12.19B");
  assert.equal(card.series.cards[1].formattedCumulative, "+$12.10B");
  assert.equal(card.series.cards[1].issuers.length, 3);
  assert.equal(card.series.cards[1].issuers.some((row) => row.ticker === "ETHW"), false);

  const { buildBtcEthEtfDailyCaption, xWeightedLength } = await loadCombinedCaption();
  const caption = buildBtcEthEtfDailyCaption(card);
  assert.equal(
    caption,
    "US spot Bitcoin ETFs recorded $643.2 million in net outflows on Oct 30, while US spot Ethereum ETFs saw $89.4 million in net outflows on the same day.",
  );
  assert.doesNotMatch(caption, /\$[A-Za-z]/);
  assert.doesNotMatch(caption, /#|@|Largest|Cumulative|Source:|IBIT|ETHA/);
  assert.ok(xWeightedLength(caption) <= 280, caption);
});

test("prior day is the previous Farside row with data and skips closed shells", () => {
  const dataset = {
    ...btcDataset,
    id: "btc-eth-etf-daily-flowboard",
    slug: "btc-eth-etf-daily-flowboard",
    name: "ETF Daily Flowboard",
    sourceLabel: "Farside",
    chartTemplates: ["split_flowboard"],
  };
  function session(asset, days) {
    return {
      url: `https://farside.co.uk/${asset.toLowerCase()}/`,
      data: {
        warnings: [],
        rows: days.flatMap(([date, total, issuers]) => [
          {
            date,
            asset,
            issuer: "Total",
            ticker: "Total",
            flowUsd: total,
            isTotal: true,
            rawValue: total == null ? "-" : String(total),
          },
          ...issuers.map(([issuer, ticker, flowUsd]) => ({
            date,
            asset,
            issuer,
            ticker,
            flowUsd,
            isTotal: false,
            rawValue: flowUsd == null ? "-" : String(flowUsd),
          })),
        ]),
      },
    };
  }
  const card = snapshotBuilders.buildBtcEthEtfDailyCard(
    dataset,
    "daily",
    session("BTC", [
      ["2026-11-06", -299_800_000, [["BlackRock", "IBIT", -200_000_000]]],
      ["2026-11-09", 0, [["BlackRock", "IBIT", null]]],
      [
        "2026-11-10",
        -284_100_000,
        [
          ["Bitwise", "BITB", -26_200_000],
          ["Fidelity", "FBTC", -33_400_000],
          ["BlackRock", "IBIT", -204_000_000],
        ],
      ],
    ]),
    session("ETH", [
      ["2026-11-06", -144_800_000, [["BlackRock", "ETHA", -100_000_000]]],
      ["2026-11-09", 0, [["BlackRock", "ETHA", null]]],
      [
        "2026-11-10",
        -70_500_000,
        [
          ["VanEck", "ETHV", -2_800_000],
          ["Grayscale Mini", "ETH", -6_600_000],
          ["BlackRock", "ETHA", -62_400_000],
        ],
      ],
    ]),
  );
  assert.equal(card.series.cards[0].periodLabel, "NOV 10");
  assert.equal(card.series.cards[0].formattedNet, "-$284.1M");
  assert.equal(card.series.cards[0].priorDay.date, "2026-11-06");
  assert.equal(card.series.cards[0].priorDay.label, "PRIOR DAY · NOV 6");
  assert.equal(card.series.cards[0].priorDay.formattedValue, "-$299.8M");
  assert.equal(card.series.cards[1].periodLabel, "NOV 10");
  assert.equal(card.series.cards[1].formattedNet, "-$70.5M");
  assert.equal(card.series.cards[1].priorDay.date, "2026-11-06");
  assert.equal(card.series.cards[1].priorDay.formattedValue, "-$144.8M");
  assert.deepEqual(
    card.series.cards[0].issuers.map((row) => [row.ticker, row.formattedValue]),
    [
      ["IBIT", "-$204M"],
      ["FBTC", "-$33M"],
      ["BITB", "-$26M"],
    ],
  );
  assert.deepEqual(
    card.series.cards[1].issuers.map((row) => [row.ticker, row.formattedValue]),
    [
      ["ETHA", "-$62M"],
      ["ETH", "-$7M"],
      ["ETHV", "-$3M"],
    ],
  );
});

test("ETH ETF daily weekly and monthly cards reuse the BTC share-card contract", () => {
  const ethDataset = {
    ...btcDataset,
    id: "eth-etf-flowboard",
    slug: "eth-etf-flowboard",
    name: "ETH ETF Flowboard",
    sourceLabel: "Farside Investors + Binance",
  };
  const ethFlowResult = {
    url: "https://farside.co.uk/eth/",
    data: {
      warnings: [],
      rows: flowRows("ETH", [
        ["2026-10-28", 10_000_000, [["BlackRock", "ETHA", 10_000_000]]],
        ["2026-10-29", -20_000_000, [["Fidelity", "FETH", -20_000_000]]],
        ["2026-10-30", 40_000_000, [["BlackRock", "ETHA", 25_000_000], ["Fidelity", "FETH", 15_000_000]]],
        ["2026-10-31", 12_000_000, [["BlackRock", "ETHA", 12_000_000]]],
        ["2026-11-02", -89_400_000, [["BlackRock", "ETHA", -41_000_000], ["Fidelity", "FETH", -25_000_000], ["Bitwise", "ETHW", -8_000_000]]],
      ]),
    },
  };
  const daily = snapshotBuilders.buildBtcEtfDailyCard(
    ethDataset,
    "daily",
    ethFlowResult,
    undefined,
    "ETH",
  );
  assert.equal(daily.title, "ETH ETF Daily Flowboard");
  assert.equal(daily.sourceLabel, "Farside");
  assert.equal(daily.metadata.asset, "ETH");
  assert.equal(daily.metadata.view, "daily");
  assert.equal(daily.headlineMetrics[0].formattedValue, "-$89.4M");
  assert.equal(daily.headlineMetrics[1].formattedValue, "ETHA -$41M");
  assert.equal(daily.series.tables[0].ticker, "ETHA");
  assert.equal(daily.series.tables.some((row) => row.ticker === "IBIT"), false);

  const weekly = snapshotBuilders.buildBtcEtfWeeklyCard(
    ethDataset,
    "weekly",
    ethFlowResult,
    undefined,
    "ETH",
  );
  assert.equal(weekly.title, "ETH ETF Weekly Flowboard");
  assert.equal(weekly.metadata.asset, "ETH");
  assert.equal(weekly.metadata.view, "weekly");
  assert.equal(weekly.series.bars.length, 5);
  assert.equal(weekly.series.tables.some((row) => row.asset === "BTC"), false);

  const month = new Date().toISOString().slice(0, 7);
  const monthlyRows = flowRows("ETH", [
    [`${month}-01`, -10_000_000, [["BlackRock", "ETHA", -10_000_000]]],
    [`${month}-02`, 4_000_000, [["Fidelity", "FETH", 4_000_000]]],
  ]);
  const monthly = snapshotBuilders.buildBtcEtfMonthlyIssuerCard(
    ethDataset,
    "monthly",
    { url: ethFlowResult.url, data: { warnings: [], rows: monthlyRows } },
    undefined,
    "ETH",
  );
  assert.equal(monthly.title, "ETH ETF Monthly Flow Report");
  assert.equal(monthly.metadata.asset, "ETH");
  assert.equal(monthly.metadata.view, "monthly");
  assert.equal(monthly.metadata.monthlyVisual, "mtd_signed_daily_flow_chart");
  assert.equal(monthly.series.bars.length, 2);
});

test("a pinned daily session renders that date when a newer session is also filled", () => {
  const dataset = {
    ...btcDataset,
    id: "btc-eth-etf-daily-flowboard",
    slug: "btc-eth-etf-daily-flowboard",
    name: "ETF Daily Flowboard",
    sourceLabel: "Farside",
    chartTemplates: ["split_flowboard"],
  };
  const btcRows = flowRows("BTC", [
    ["2026-11-19", -10_000_000, [["BlackRock", "IBIT", -10_000_000]]],
    ["2026-11-20", -20_000_000, [["BlackRock", "IBIT", -20_000_000]]],
    ["2026-11-23", -30_000_000, [["BlackRock", "IBIT", -30_000_000]]],
  ]);
  const ethRows = flowRows("ETH", [
    ["2026-11-19", -1_000_000, [["BlackRock", "ETHA", -1_000_000]]],
    ["2026-11-20", -2_000_000, [["BlackRock", "ETHA", -2_000_000]]],
    ["2026-11-23", -3_000_000, [["BlackRock", "ETHA", -3_000_000]]],
  ]);
  const pinned = snapshotBuilders.buildBtcEthEtfDailyCard(
    dataset,
    "daily",
    { url: "https://farside.co.uk/btc/", data: { warnings: [], rows: btcRows } },
    { url: "https://farside.co.uk/eth/", data: { warnings: [], rows: ethRows } },
    "2026-11-20",
  );
  assert.equal(pinned.metadata.latestCompletedDate, "2026-11-20");
  assert.equal(pinned.metadata.ethLatestCompletedDate, "2026-11-20");
  assert.equal(pinned.series.cards[0].date, "2026-11-20");
  assert.equal(pinned.series.cards[1].date, "2026-11-20");
  assert.equal(pinned.series.cards[0].priorDay.date, "2026-11-19");
});

test("monthly flow report uses the latest completed month when the calendar month is empty", () => {
  const monthly = snapshotBuilders.buildBtcEtfMonthlyIssuerCard(
    btcDataset,
    "monthly",
    btcFlowResult,
  );
  assert.equal(monthly.metadata.month, "2026-06");
  assert.equal(monthly.metadata.view, "monthly");
  assert.equal(monthly.series.bars.length, 5);
  assert.equal(monthly.title, "BTC ETF Monthly Flow Report");
});
