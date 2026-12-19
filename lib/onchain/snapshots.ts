import { loadAltcoinEtpBoard } from "./altcoinEtp";
import { loadEuBtcEthEtpBoard } from "./euBtcEthEtp";
import { datasetRegistry } from "./registry";
import type {
  ChartSnapshot,
  DatasetRegistryItem,
  HeadlineMetric,
  DatasetStatus,
} from "./types";
import {
  formatCompactUsd,
  formatFlowCardAmount,
  formatFlowWholeMillions,
  formatSignedPercent,
  formatSignedUsd,
} from "../formatters";
import {
  cumulative_sum,
  long_short_imbalance,
  marketShares,
  rolling_20d,
  safeChangePct,
  streak_count,
  supply_pressure_score,
} from "../metrics";
import {
  fetchChainRevenue,
  fetchStablecoinSupplyByChain,
  fetchDexVolumeByChain,
  fetchProtocolRevenue,
  fetchDexProtocols,
  fetchPerpProtocols,
  fetchCexTransparency,
} from "./sources/defillama";
import { fetchChainRevenueDaily } from "./sources/chainRevenue";
import { fetchJson } from "./sources/http";
import {
  fetchProtocolRevenueHistory,
  formatProtocolRevenueAmount,
  formatProtocolRevenueShare,
  protocolRevenueCopy,
  rankProtocolRevenuePeriod,
  type ProtocolRevenueKind,
} from "./protocolRevenue";
import { buildProtocolRevenueCaption } from "./protocolRevenueCaption";
import {
  assessChainRevenueYear,
  chainRevenueYearRange,
  CHAIN_REVENUE_YEAR_KEEP_DAYS,
  previousChainRevenueYear,
  priorYearTopSlugs,
  rankChainRevenueYear,
} from "./chainRevenueYearly";
import { buildChainRevenueYearlyCaption } from "./chainRevenueYearlyCaption";
import { rankStablecoinYear } from "./stablecoinSupplyYearly";
import { buildStablecoinSupplyYearlyCaption } from "./stablecoinSupplyYearlyCaption";
import { buildYearlyPanels } from "./btcEthEtfYear";
import { buildBtcEthEtfYearlyCaption } from "./btcEthEtfYearlyCaption";
import {
  assessChainRevenueDay,
  assessChainRevenuePeriod,
  CHAIN_REVENUE_MONTH_KEEP_DAYS,
  CHAIN_REVENUE_WEEK_KEEP_DAYS,
  formatChainRevenueAmount,
  formatChainRevenueShare,
  lastCompletedUtcMonth,
  lastCompletedUtcWeek,
  latestCompleteChainRevenueDay,
  latestCompletedUtcDay,
  previousUtcMonth,
  previousUtcWeek,
  rankChainRevenueDay,
  rankChainRevenuePeriod,
  sumChainRevenue,
  topChainSlugs,
  type RevenueChain,
  type RevenueDays,
} from "./chainRevenueDaily";
import { chainRevenueMonthCopy, chainRevenueWeekCopy } from "./chainRevenueCaption";
import { applyChainRevenueCardLogos } from "./chainRevenueLogos";
import { createChainMention } from "@/lib/share/chain-x-handles";
import {
  buildStablecoinSupplyCaption,
  fetchStablecoinHistory,
  periodRange,
  priorPeriodRange,
  rankStablecoinPeriod,
  stablecoinMonthCopy,
  stablecoinWeekCopy,
  formatSupplyCompact,
  formatSignedSupplyPercent,
  type FetchJson,
  type StablecoinHistory,
  type StablecoinPeriodKind,
} from "./stablecoinSupply";
import {
  fetchBtcEtfFlows,
  fetchEthEtfFlows,
  type EtfFlowRow,
} from "./sources/farside";
import { buildWeeklyPanels } from "./btcEthEtfWeek";
import { buildMonthlyPanels } from "./btcEthEtfMonth";
import { fetchStablecoinNetTransfersLatest } from "./sources/dune";
import { largeHolderMissingConfig } from "./sources/etherscan";
import { whaleTransferMissingConfig } from "./sources/whaleAlert";
import {
  loadLatestChartSnapshot,
  markSnapshotStale,
  saveChartSnapshot,
  sourceRun,
  withoutSnapshotWrites,
} from "./storage";

const exports = ["1600x900", "1200x1200", "1080x1350", "1536x1024"] as const;
const STALE_STATUS = "stale";
const emptySeries = () => ({
  bars: [],
  lines: [],
  areas: [],
  cards: [],
  tables: [],
  calendar: [],
});
function base(d: DatasetRegistryItem, period: string): ChartSnapshot {
  return {
    datasetId: d.id,
    datasetSlug: d.slug,
    title: d.name,
    subtitle: d.description,
    date: new Date().toISOString().slice(0, 10),
    period,
    category: d.category,
    status: d.status,
    freshness: {
      status:
        d.status === "source_config_required"
          ? "source_config_required"
          : "missing",
      lastUpdatedAt: null,
      source: d.primarySource,
      fallbackUsed: false,
      missingConfig: d.requiredEnv.filter((k) => !process.env[k]),
      message: null,
    },
    headlineMetrics: [],
    series: emptySeries(),
    insights: [],
    sourceLabel: d.sourceLabel,
    sourceUrl: null,
    exportFormats: [...exports],
    warnings: [],
    metadata: { category: d.category, chartType: d.chartTemplates[0] },
  };
}
const metric = (
  label: string,
  value: number | string | null,
  formattedValue: string,
  change: number | null = null,
): HeadlineMetric => ({
  label,
  value,
  formattedValue,
  change,
  changeLabel: change == null ? null : formatSignedPercent(change),
  trend:
    change == null
      ? "neutral"
      : change > 0
        ? "up"
        : change < 0
          ? "down"
          : "flat",
});
function valueFor(row: any, period: string) {
  if (period === "24h")
    return row.value24h ?? row.revenue_24h ?? row.volume_24h ?? row.value;
  if (period === "30d" || period === "monthly")
    return row.value30d ?? row.value7d ?? row.value24h ?? row.value;
  return row.value7d ?? row.value24h ?? row.value30d ?? row.value;
}
function rankRows(rows: any[], period: string, labelKey = "name") {
  const sorted = [...rows]
    .map((r) => ({
      ...r,
      value: valueFor(r, period),
      name: r[labelKey] || r.name || r.chain || r.protocol || r.exchange,
    }))
    .filter((r) => Number.isFinite(r.value) && r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 15);
  const shares = marketShares(sorted.map((r) => ({ value: r.value })));
  return sorted.map((r, i) => ({ ...r, rank: i + 1, marketShare: shares[i] }));
}
async function withFallback(
  d: DatasetRegistryItem,
  period: string,
  builder: () => Promise<ChartSnapshot>,
): Promise<ChartSnapshot> {
  try {
    const snap = await builder();
    if (
      snap.status === "active" &&
      (snap.series.bars.length ||
        snap.series.cards.length ||
        snap.series.tables.length ||
        snap.series.calendar.length ||
        snap.series.lines.length)
    )
      await saveChartSnapshot(snap);
    return snap;
  } catch (error: any) {
    const latest = await loadLatestChartSnapshot(d.slug);
    if (latest)
      return markSnapshotStale(
        latest,
        `Source fetch failed; serving latest successful snapshot. ${error?.message || ""}`,
      );
    return {
      ...base(d, period),
      status: "source_error",
      freshness: {
        status: "source_error",
        lastUpdatedAt: null,
        source: d.primarySource,
        fallbackUsed: false,
        missingConfig: [],
        message: error?.message || "Source fetch failed",
      },
      sourceUrl: error?.url || null,
      warnings: [
        "No successful cached snapshot is available. Empty chart panels are suppressed and no fake data is emitted.",
      ],
    };
  }
}
async function resultOrThrow<T extends { ok: boolean; [k: string]: any }>(
  slug: string,
  source: string,
  started: string,
  result: T,
) {
  if (!result.ok) {
    await sourceRun(
      slug,
      result.source || source,
      started,
      result.status || "source_error",
      0,
      result.message || "Source failed",
      null,
    );
    const err: any = new Error(result.message || "Source failed");
    err.url = result.url || null;
    throw err;
  }
  await sourceRun(
    slug,
    result.source || source,
    started,
    "success",
    result.rowsFetched || 0,
    null,
    result.data,
  );
  return result;
}

async function buildDefillamaLeaderboard(
  d: DatasetRegistryItem,
  period: string,
  fetcher: any,
  noun: string,
) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const fetched = await fetcher();
    const result: any = await resultOrThrow(
      d.slug,
      fetched.source || "DefiLlama",
      started,
      fetched,
    );
    const rows = rankRows(result.data, period);
    const total = rows.reduce((a, r) => a + r.value, 0);
    if (!rows.length) throw new Error(`${d.name} returned no ranked rows`);
    const top = rows[0];
    return {
      ...base(d, period),
      status: "active",
      freshness: {
        status: "fresh",
        lastUpdatedAt: new Date().toISOString(),
        source: "DefiLlama",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Leader", top.name, top.name),
        metric(`${period.toUpperCase()} total`, total, formatCompactUsd(total)),
        metric(
          "Leader share",
          top.marketShare,
          formatSignedPercent(top.marketShare).replace("+", ""),
        ),
      ],
      series: {
        ...emptySeries(),
        bars: rows.map((r) => ({
          name: r.name,
          value: r.value,
          rank: r.rank,
          marketShare: r.marketShare,
          chain: r.chain,
          category: r.category,
          openInterest: r.openInterest,
        })),
        tables: rows,
      },
      insights: [
        `${top.name} leads ${noun} for ${period}.`,
        `Top ${rows.length} rows represent ${formatCompactUsd(total)} in tracked ${noun}.`,
        `${rows[1]?.name || "The second-ranked row"} is the next largest contributor.`,
      ],
      sourceUrl: result.url,
      metadata: {
        ...base(d, period).metadata,
        rowsFetched: result.rowsFetched,
      },
    };
  });
}
async function buildStablecoinSupply(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const result: any = await resultOrThrow(
      d.slug,
      "DefiLlama",
      started,
      await fetchStablecoinSupplyByChain(),
    );
    const sorted = rankRows(
      result.data.map((r: any) => ({ ...r, value: r.supply, name: r.chain })),
      period,
    );
    const total = sorted.reduce((a, r) => a + r.value, 0);
    const top = sorted[0];
    if (!top) throw new Error("Stablecoin supply returned no chain rows");
    return {
      ...base(d, period),
      status: "active",
      freshness: {
        status: "fresh",
        lastUpdatedAt: new Date().toISOString(),
        source: "DefiLlama",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Total tracked supply", total, formatCompactUsd(total)),
        metric("Largest chain", top.name, top.name),
        metric(
          "Top-chain share",
          top.marketShare,
          formatSignedPercent(top.marketShare).replace("+", ""),
        ),
      ],
      series: {
        ...emptySeries(),
        bars: sorted.map((r) => ({
          name: r.name,
          value: r.value,
          rank: r.rank,
          marketShare: r.marketShare,
          usdc: r.usdc,
          usdt: r.usdt,
        })),
        cards: sorted.slice(0, 6),
      },
      insights: [
        `${top.name} is the largest tracked stablecoin chain.`,
        `USDC/USDT splits are included when DefiLlama exposes issuer-level chain supply.`,
        `Top-chain share is ${formatSignedPercent(top.marketShare).replace("+", "")}.`,
      ],
      sourceUrl: result.url,
      metadata: {
        ...base(d, period).metadata,
        rowsFetched: result.rowsFetched,
      },
    };
  });
}
type CompletedEtfDay = { total: EtfFlowRow; issuers: EtfFlowRow[] };
const hasIssuerFlow = (row: EtfFlowRow) => !row.isTotal && row.flowUsd != null;
function completedEtfDays(rows: EtfFlowRow[]) {
  const byDate = new Map<
    string,
    { total?: EtfFlowRow; issuers: EtfFlowRow[] }
  >();
  for (const row of rows) {
    const entry = byDate.get(row.date) || { issuers: [] };
    if (row.isTotal && row.flowUsd != null) entry.total = row;
    if (hasIssuerFlow(row)) entry.issuers.push(row);
    byDate.set(row.date, entry);
  }
  return [...byDate.entries()]
    .map(([date, entry]) =>
      entry.total && entry.issuers.length
        ? { date, total: entry.total, issuers: entry.issuers }
        : null,
    )
    .filter((day): day is CompletedEtfDay & { date: string } => Boolean(day))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export function getLatestCompletedEtfDays(
  rows: EtfFlowRow[],
  asset: "BTC" | "ETH",
  count = 5,
) {
  return completedEtfDays(rows.filter((r) => r.asset === asset)).slice(-count);
}
export function getLatestCompletedBtcEtfRow(rows: EtfFlowRow[]) {
  return completedEtfDays(rows.filter((r) => r.asset === "BTC")).at(-1) || null;
}
export function getLatestCompletedBtcEtfDays(rows: EtfFlowRow[], count = 5) {
  return getLatestCompletedEtfDays(rows, "BTC", count);
}
export function getIssuerBreadth(rows: EtfFlowRow[]) {
  return {
    positive: rows.filter((r) => Number(r.flowUsd) > 0).length,
    negative: rows.filter((r) => Number(r.flowUsd) < 0).length,
  };
}
export function formatIssuerFlow(value: number | null | undefined) {
  return formatSignedUsd(Number(value) || 0);
}
export function getTopIssuerContributors(rows: EtfFlowRow[], count = 5) {
  return issuerBars(rows).slice(0, count);
}
function summarizeEtf(rows: EtfFlowRow[], asset: "BTC" | "ETH") {
  const days = completedEtfDays(rows.filter((r) => r.asset === asset));
  const totals = days.map((d) => d.total);
  const values = totals.map((r) => r.flowUsd || 0);
  const cumulative = cumulative_sum(values);
  const latestDay = days.at(-1) || null;
  const latest = latestDay?.total;
  const issuerLatest = latestDay?.issuers || [];
  const inflow =
    [...issuerLatest]
      .filter((r) => Number(r.flowUsd) > 0)
      .sort((a, b) => (b.flowUsd || 0) - (a.flowUsd || 0))[0] || null;
  const outflow =
    [...issuerLatest]
      .filter((r) => Number(r.flowUsd) < 0)
      .sort((a, b) => (a.flowUsd || 0) - (b.flowUsd || 0))[0] || null;
  const five = values.slice(-5).reduce((a, b) => a + b, 0);
  const twenty = rolling_20d(values) || 0;
  return {
    asset,
    days,
    totals,
    values,
    cumulative,
    latest,
    latestCompletedDate: latest?.date || null,
    issuerLatest,
    inflow,
    outflow,
    five,
    twenty,
    streak: streak_count(values),
    totalFlow: cumulative.at(-1) || 0,
    weekly: values.slice(-5).reduce((a, b) => a + b, 0),
    monthly: values.slice(-20).reduce((a, b) => a + b, 0),
  };
}
function issuerBars(
  rows: EtfFlowRow[],
  inflow?: EtfFlowRow | null,
  outflow?: EtfFlowRow | null,
) {
  return rows
    .filter(
      (r) => Number.isFinite(Number(r.flowUsd)) && Number(r.flowUsd) !== 0,
    )
    .map((r) => ({
      name: r.issuer,
      ticker: r.ticker,
      value: r.flowUsd,
      asset: r.asset,
      isLargestInflow: r.ticker === inflow?.ticker,
      isLargestOutflow: r.ticker === outflow?.ticker,
    }))
    .sort(
      (a, b) => Math.abs(Number(b.value) || 0) - Math.abs(Number(a.value) || 0),
    );
}
function monthDayLabel(date: string | null) {
  if (!date) return "";
  return new Date(`${date}T00:00:00Z`)
    .toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
    })
    .toUpperCase();
}
function dateNetFlowLabel(date: string | null, value?: number | null) {
  const flowDirection = Number(value) >= 0 ? "NET INFLOW" : "NET OUTFLOW";
  if (!date) return flowDirection;
  return `${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).toUpperCase()} ${flowDirection}`;
}
function dayMetricLabel(
  value: number | null | undefined,
  positiveLabel: string,
  negativeLabel: string,
) {
  const n = Number(value) || 0;
  if (n > 0) return positiveLabel;
  if (n < 0) return negativeLabel;
  return "Flattest Day";
}
function sourceSafeBase(
  d: DatasetRegistryItem,
  period: string,
  title: string,
  subtitle: string,
) {
  const sourceLabel =
    d.slug === "btc-etf-flowboard" || d.slug === "eth-etf-flowboard"
      ? "Farside"
      : d.sourceLabel.replace(/^Source:\s*/i, "");
  return {
    ...base(d, period),
    title,
    subtitle,
    sourceLabel,
    exportFormats: ["1200x1200" as const],
  };
}
function humanDate(date: string | null) {
  return date
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
      })
    : "";
}
function issuerShare(driver: any, rows: EtfFlowRow[]) {
  const totalSameSign = rows
    .filter(
      (r) =>
        Number(r.flowUsd) * Number(driver?.flowUsd ?? driver?.value ?? 0) > 0,
    )
    .reduce((a, r) => a + Math.abs(Number(r.flowUsd) || 0), 0);
  const denom =
    totalSameSign ||
    rows.reduce((a, r) => a + Math.abs(Number(r.flowUsd) || 0), 0) ||
    Math.abs(Number(driver?.flowUsd ?? driver?.value ?? 0)) ||
    1;
  return Math.round(
    (Math.abs(Number(driver?.flowUsd ?? driver?.value ?? 0)) / denom) * 100,
  );
}
function directionalIssuerDriver(rows: EtfFlowRow[], netFlow: number | null | undefined) {
  const wantsInflow = Number(netFlow) >= 0;
  const signedRows = rows.filter((row) =>
    wantsInflow ? Number(row.flowUsd) > 0 : Number(row.flowUsd) < 0,
  );
  return (
    signedRows.sort((a, b) =>
      wantsInflow
        ? Number(b.flowUsd || 0) - Number(a.flowUsd || 0)
        : Number(a.flowUsd || 0) - Number(b.flowUsd || 0),
    )[0] || null
  );
}
function driverMetric(row: any, _share?: number) {
  const value = row?.value ?? row?.flowUsd ?? null;
  return metric(
    Number(value) >= 0 ? "Largest Inflow" : "Largest Outflow",
    value,
    row ? `${row.ticker || row.name} ${formatIssuerFlow(value)}` : "Pending",
  );
}
function issuerMetric(label: string, row: any) {
  return metric(
    label,
    row?.value ?? row?.flowUsd ?? null,
    row
      ? `${row.ticker || row.name} · ${formatIssuerFlow(row.value ?? row.flowUsd)}`
      : "Pending",
  );
}
export function buildBtcEtfDailyCard(
  d: DatasetRegistryItem,
  period: string,
  flowResult: any,
  price?: any,
  asset: "BTC" | "ETH" = "BTC",
) {
  const summary = summarizeEtf(flowResult.data.rows, asset);
  if (!summary.latest)
    throw new Error(
      asset === "ETH"
        ? "ETH ETF flow parser found no completed total + issuer rows"
        : "BTC ETF flow parser found no completed total + issuer rows",
    );
  const contributors = getTopIssuerContributors(summary.issuerLatest, 5);
  const driver = directionalIssuerDriver(
    summary.issuerLatest,
    summary.latest.flowUsd,
  );
  const share = driver ? issuerShare(driver, summary.issuerLatest) : 0;
  const noInflow =
    !summary.inflow &&
    summary.issuerLatest.some((row) => Number.isFinite(Number(row.flowUsd)));
  const driverSentence = driver
    ? `${driver.ticker} drove roughly ${share}% of the move.`
    : "Issuer driver data is unavailable.";
  return {
    ...sourceSafeBase(
      d,
      period,
      asset === "ETH" ? "ETH ETF Daily Flowboard" : "BTC ETF Daily Flowboard",
      asset === "ETH"
        ? "Latest capital movement across US spot Ethereum ETFs."
        : "Latest capital movement across US spot Bitcoin ETFs.",
    ),
    exportFormats: ["1536x1024" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: new Date().toISOString(),
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      {
        ...metric(
          dateNetFlowLabel(summary.latestCompletedDate, summary.latest.flowUsd),
          summary.latest.flowUsd,
          formatSignedUsd(summary.latest.flowUsd),
        ),
        periodLabel: dateNetFlowLabel(
          summary.latestCompletedDate,
          summary.latest.flowUsd,
        ).replace(/ NET (?:IN|OUT)FLOW$/, ""),
        metricLabel:
          Number(summary.latest.flowUsd) >= 0 ? "NET INFLOW" : "NET OUTFLOW",
      },
      driverMetric(driver),
      metric(
        "Cumulative Net Flow",
        summary.totalFlow,
        formatSignedUsd(summary.totalFlow),
      ),
    ],
    series: {
      ...emptySeries(),
      bars: [],
      lines: [],
      cards: [
        {
          label:
            Number(driver?.flowUsd ?? 0) >= 0
              ? "Largest Inflow"
              : "Largest Outflow",
          value: driver?.issuer || "Pending",
          ticker: driver?.ticker || null,
          amount: driver?.flowUsd || null,
          share,
        },
        {
          label: "Cumulative Net Flow",
          value: formatSignedUsd(summary.totalFlow),
          amount: summary.totalFlow,
        },
      ],
      tables: contributors,
    },
    insights: [
      `${asset} ETFs recorded ${formatSignedUsd(summary.latest.flowUsd)} on ${humanDate(summary.latest.date)}.`,
      driverSentence,
      noInflow
        ? "No issuer posted inflows."
        : `${summary.inflow?.ticker || summary.inflow?.issuer} led issuer inflows.`,
    ],
    sourceUrl: flowResult.url,
    warnings: flowResult.data.warnings || [],
    metadata: {
      ...base(d, period).metadata,
      asset,
      view: "daily",
      latestCompletedDate: summary.latestCompletedDate,
      maxIssuerContributors: contributors.length,
      defaultExportFormat: "1536x1024",
    },
  };
}
function splitFlowPanel(asset: "BTC" | "ETH", summary: ReturnType<typeof summarizeEtf>) {
  const net = Number(summary.latest?.flowUsd) || 0;
  const contributors = getTopIssuerContributors(summary.issuerLatest, 3);
  const driver = directionalIssuerDriver(summary.issuerLatest, summary.latest?.flowUsd);
  const periodLabel = monthDayLabel(summary.latestCompletedDate);
  // Previous trading session: the prior completed Farside row. Weekends, holidays,
  // and dash-only shells are not completed rows, so Monday shows Friday.
  const previous = summary.days.length >= 2 ? summary.days[summary.days.length - 2] : null;
  const priorFlow = previous?.total.flowUsd;
  return {
    asset,
    date: summary.latestCompletedDate,
    periodLabel,
    metricLabel: net >= 0 ? "NET INFLOW" : "NET OUTFLOW",
    netFlow: net,
    formattedNet: formatFlowCardAmount(net),
    largest: driver
      ? {
          ticker: driver.ticker,
          issuer: driver.issuer,
          value: driver.flowUsd,
          formattedValue: formatFlowWholeMillions(driver.flowUsd),
        }
      : null,
    priorDay:
      previous && priorFlow != null && Number.isFinite(Number(priorFlow))
        ? {
            date: previous.date,
            label: `PRIOR DAY · ${monthDayLabel(previous.date)}`,
            value: Number(priorFlow),
            formattedValue: formatFlowCardAmount(priorFlow),
          }
        : null,
    cumulative: summary.totalFlow,
    formattedCumulative: formatFlowCardAmount(summary.totalFlow),
    issuers: contributors.map((row) => ({
      ticker: row.ticker,
      name: row.name,
      value: row.value,
      formattedValue: formatFlowWholeMillions(row.value),
    })),
  };
}
function clipEtfRows(rows: EtfFlowRow[], sessionDate?: string | null) {
  if (!sessionDate || !/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) return rows;
  return rows.filter((row) => row.date <= sessionDate);
}

export function buildBtcEthEtfDailyCard(
  d: DatasetRegistryItem,
  period: string,
  btcResult: any,
  ethResult: any,
  sessionDate?: string | null,
) {
  const btc = summarizeEtf(clipEtfRows(btcResult.data.rows, sessionDate), "BTC");
  const eth = summarizeEtf(clipEtfRows(ethResult.data.rows, sessionDate), "ETH");
  if (
    sessionDate &&
    (btc.latestCompletedDate !== sessionDate || eth.latestCompletedDate !== sessionDate)
  ) {
    throw new Error(
      `Combined ETF snapshot does not include a completed BTC and ETH session on ${sessionDate}.`,
    );
  }
  if (!btc.latest) {
    throw new Error("BTC ETF flow parser found no completed total + issuer rows");
  }
  if (!eth.latest) {
    throw new Error("ETH ETF flow parser found no completed total + issuer rows");
  }
  const btcPanel = splitFlowPanel("BTC", btc);
  const ethPanel = splitFlowPanel("ETH", eth);
  const flowMetric = (
    asset: "BTC" | "ETH",
    panel: ReturnType<typeof splitFlowPanel>,
    summary: ReturnType<typeof summarizeEtf>,
  ) => ({
    ...metric(
      `${asset} ${dateNetFlowLabel(summary.latestCompletedDate, summary.latest?.flowUsd)}`,
      summary.latest?.flowUsd ?? null,
      panel.formattedNet,
    ),
    periodLabel: panel.periodLabel,
    metricLabel: panel.metricLabel,
  });
  return {
    ...sourceSafeBase(
      d,
      period,
      "ETF Daily Flowboard",
      "Latest capital movement across US spot Bitcoin and Ethereum ETFs.",
    ),
    sourceLabel: "Farside",
    exportFormats: ["1600x900" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: new Date().toISOString(),
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      flowMetric("BTC", btcPanel, btc),
      flowMetric("ETH", ethPanel, eth),
      metric("BTC cumulative", btc.totalFlow, btcPanel.formattedCumulative),
      metric("ETH cumulative", eth.totalFlow, ethPanel.formattedCumulative),
    ],
    series: {
      ...emptySeries(),
      cards: [btcPanel, ethPanel],
      tables: [btcPanel, ethPanel].flatMap((panel) =>
        panel.issuers.map((row) => ({ ...row, asset: panel.asset })),
      ),
    },
    insights: [
      `Bitcoin ETFs recorded ${btcPanel.formattedNet} on ${humanDate(btc.latest.date)}.`,
      `Ethereum ETFs recorded ${ethPanel.formattedNet} on ${humanDate(eth.latest.date)}.`,
      btcPanel.largest
        ? `${btcPanel.largest.ticker} was the largest Bitcoin issuer move.`
        : "Bitcoin issuer detail is unavailable.",
      ethPanel.largest
        ? `${ethPanel.largest.ticker} was the largest Ethereum issuer move.`
        : "Ethereum issuer detail is unavailable.",
    ],
    sourceUrl: btcResult.url || ethResult.url || null,
    warnings: [...(btcResult.data.warnings || []), ...(ethResult.data.warnings || [])],
    metadata: {
      ...base(d, period).metadata,
      layout: "btc-eth-split",
      view: "daily",
      asset: "BTC+ETH",
      assets: ["BTC", "ETH"],
      latestCompletedDate: btc.latestCompletedDate,
      ethLatestCompletedDate: eth.latestCompletedDate,
      defaultExportFormat: "1600x900",
      ethSourceUrl: ethResult.url || null,
    },
  };
}
export function buildBtcEthEtfWeeklyCard(
  d: DatasetRegistryItem,
  period: string,
  btcResult: any,
  ethResult: any,
  now: Date = new Date(),
) {
  const model = buildWeeklyPanels(btcResult?.data?.rows || [], ethResult?.data?.rows || [], now);
  if (!model.panels) {
    throw new Error(model.decision.message || "No completed BTC+ETH ETF week is available.");
  }
  const [btcPanel, ethPanel] = model.panels;
  const present = (panel: typeof btcPanel) => ({
    asset: panel.asset,
    weekStart: panel.weekStart,
    weekEnd: panel.weekEnd,
    periodLabel: panel.periodLabel,
    captionRange: panel.captionRange,
    metricLabel: panel.metricLabel,
    netFlow: panel.netFlow,
    formattedNet: formatFlowCardAmount(panel.netFlow),
    priorWeek:
      panel.priorWeek == null
        ? null
        : {
            label: "PRIOR WEEK",
            value: panel.priorWeek,
            formattedValue: formatFlowCardAmount(panel.priorWeek),
          },
    cumulative: panel.cumulative,
    formattedCumulative: formatFlowCardAmount(panel.cumulative),
    days: panel.days.map((day) => ({
      ...day,
      formattedValue: formatFlowWholeMillions(day.value),
    })),
    issuers: panel.issuers.map((row) => ({
      ...row,
      formattedValue: formatFlowWholeMillions(row.value),
    })),
  });
  const btc = present(btcPanel);
  const eth = present(ethPanel);
  const lastDay = model.decision.tradingDays[model.decision.tradingDays.length - 1];
  return {
    ...sourceSafeBase(
      d,
      period,
      "ETF Weekly Flowboard",
      "Weekly capital movement across US spot Bitcoin and Ethereum ETFs.",
    ),
    sourceLabel: "Farside",
    exportFormats: ["1600x900" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: new Date().toISOString(),
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      metric(`BTC ${btc.metricLabel}`, btc.netFlow, btc.formattedNet),
      metric(`ETH ${eth.metricLabel}`, eth.netFlow, eth.formattedNet),
      metric("BTC cumulative", btc.cumulative, btc.formattedCumulative),
      metric("ETH cumulative", eth.cumulative, eth.formattedCumulative),
    ],
    series: {
      ...emptySeries(),
      cards: [btc, eth],
      tables: [btc, eth].flatMap((panel) => panel.issuers.map((row) => ({ ...row, asset: panel.asset }))),
    },
    insights: [
      `Bitcoin ETFs recorded ${btc.formattedNet} for ${btc.captionRange}.`,
      `Ethereum ETFs recorded ${eth.formattedNet} for ${eth.captionRange}.`,
    ],
    sourceUrl: btcResult.url || ethResult.url || null,
    warnings: [...(btcResult.data?.warnings || []), ...(ethResult.data?.warnings || [])],
    metadata: {
      ...base(d, period).metadata,
      layout: "btc-eth-weekly-split",
      view: "weekly",
      asset: "BTC+ETH",
      assets: ["BTC", "ETH"],
      weekStart: model.decision.weekStart,
      weekEnd: model.decision.weekEnd,
      tradingDays: model.decision.tradingDays,
      tradingDayCount: model.decision.tradingDays.length,
      captionRange: btc.captionRange,
      latestCompletedDate: lastDay,
      ethLatestCompletedDate: lastDay,
      defaultExportFormat: "1536x1134",
      ethSourceUrl: ethResult.url || null,
    },
  };
}
export function buildBtcEthEtfMonthlyCard(
  d: DatasetRegistryItem,
  period: string,
  btcResult: any,
  ethResult: any,
  now: Date = new Date(),
) {
  const model = buildMonthlyPanels(btcResult?.data?.rows || [], ethResult?.data?.rows || [], now);
  if (!model.panels) {
    throw new Error(model.decision.message || "No completed BTC+ETH ETF month is available.");
  }
  const [btcPanel, ethPanel] = model.panels;
  const present = (panel: typeof btcPanel) => ({
    asset: panel.asset,
    monthStart: panel.monthStart,
    monthEnd: panel.monthEnd,
    periodLabel: panel.periodLabel,
    captionRange: panel.captionRange,
    metricLabel: panel.metricLabel,
    netFlow: panel.netFlow,
    formattedNet: formatFlowCardAmount(panel.netFlow),
    priorWeek:
      panel.priorMonth == null
        ? null
        : {
            label: panel.priorMonthLabel,
            value: panel.priorMonth,
            formattedValue: formatFlowCardAmount(panel.priorMonth),
          },
    cumulative: panel.cumulative,
    formattedCumulative: formatFlowCardAmount(panel.cumulative),
    days: panel.weeks.map((week) => ({
      date: week.start,
      label: week.label,
      value: week.value,
      formattedValue: formatFlowWholeMillions(week.value),
    })),
    issuers: panel.issuers.map((row) => ({
      ...row,
      formattedValue: formatFlowWholeMillions(row.value),
    })),
  });
  const btc = present(btcPanel);
  const eth = present(ethPanel);
  const lastDay = model.decision.tradingDays[model.decision.tradingDays.length - 1];
  return {
    ...sourceSafeBase(
      d,
      period,
      "ETF Monthly Flowboard",
      "Monthly capital movement across US spot Bitcoin and Ethereum ETFs.",
    ),
    sourceLabel: "Farside",
    exportFormats: ["1600x900" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: new Date().toISOString(),
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      metric(`BTC ${btc.metricLabel}`, btc.netFlow, btc.formattedNet),
      metric(`ETH ${eth.metricLabel}`, eth.netFlow, eth.formattedNet),
      metric("BTC cumulative", btc.cumulative, btc.formattedCumulative),
      metric("ETH cumulative", eth.cumulative, eth.formattedCumulative),
    ],
    series: {
      ...emptySeries(),
      cards: [btc, eth],
      tables: [btc, eth].flatMap((panel) => panel.issuers.map((row) => ({ ...row, asset: panel.asset }))),
    },
    insights: [
      `Bitcoin ETFs recorded ${btc.formattedNet} for ${btc.captionRange}.`,
      `Ethereum ETFs recorded ${eth.formattedNet} for ${eth.captionRange}.`,
    ],
    sourceUrl: btcResult.url || ethResult.url || null,
    warnings: [...(btcResult.data?.warnings || []), ...(ethResult.data?.warnings || [])],
    metadata: {
      ...base(d, period).metadata,
      layout: "btc-eth-monthly-split",
      view: "monthly",
      asset: "BTC+ETH",
      assets: ["BTC", "ETH"],
      monthStart: model.decision.monthStart,
      monthEnd: model.decision.monthEnd,
      tradingDays: model.decision.tradingDays,
      tradingDayCount: model.decision.tradingDays.length,
      weekCount: btc.days.length,
      captionRange: btc.captionRange,
      latestCompletedDate: lastDay,
      ethLatestCompletedDate: lastDay,
      defaultExportFormat: "1536x1134",
      ethSourceUrl: ethResult.url || null,
    },
  };
}
export function buildBtcEtfWeeklyCard(
  d: DatasetRegistryItem,
  period: string,
  flowResult: any,
  price?: any,
  asset: "BTC" | "ETH" = "BTC",
) {
  const summary = summarizeEtf(flowResult.data.rows, asset);
  if (summary.days.length < 1)
    throw new Error(
      asset === "ETH"
        ? "ETH ETF weekly flowboard found no completed rows"
        : "BTC ETF weekly flowboard found no completed rows",
    );
  const weekDays = getLatestCompletedBtcEtfDays(flowResult.data.rows, 5);
  const scopedWeekDays =
    asset === "ETH"
      ? getLatestCompletedEtfDays(flowResult.data.rows, "ETH", 5)
      : weekDays;
  const weeklyNet = scopedWeekDays.reduce((a, d) => a + (d.total.flowUsd || 0), 0);
  const issuerMap = new Map<string, any>();
  for (const day of scopedWeekDays)
    for (const row of day.issuers.filter((r) => Number(r.flowUsd) !== 0)) {
      const g = issuerMap.get(row.ticker) || {
        name: row.issuer,
        ticker: row.ticker,
        value: 0,
        asset,
      };
      g.value += row.flowUsd || 0;
      issuerMap.set(row.ticker, g);
    }
  const allIssuers = [...issuerMap.values()]
    .filter((row) => Number(row.value) !== 0)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const issuers = allIssuers.slice(0, 5);
  const topIssuer = allIssuers[0] || null;
  const topIssuerShare = topIssuer
    ? Math.round(
        (Math.abs(topIssuer.value) /
          (allIssuers.reduce(
            (a, row) => a + Math.abs(Number(row.value) || 0),
            0,
          ) ||
            Math.abs(topIssuer.value) ||
            1)) *
          100,
      )
    : 0;
  const largestDay = [...scopedWeekDays].sort(
    (a, b) => Math.abs(b.total.flowUsd || 0) - Math.abs(a.total.flowUsd || 0),
  )[0];
  const largestOutflowDay =
    [...scopedWeekDays]
      .filter((day) => Number(day.total.flowUsd) < 0)
      .sort((a, b) => (a.total.flowUsd || 0) - (b.total.flowUsd || 0))[0] ||
    null;
  const largestMetricDay = largestOutflowDay || largestDay;
  const largestLabel = largestOutflowDay ? "Largest Outflow" : "Largest Move";
  return {
    ...sourceSafeBase(
      d,
      period,
      asset === "ETH" ? "ETH ETF Weekly Flowboard" : "BTC ETF Weekly Flowboard",
      asset === "ETH"
        ? "Five-session view of ETH ETF capital movement."
        : "Five-session view of BTC ETF capital movement.",
    ),
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: new Date().toISOString(),
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      {
        ...metric("Net Flow", weeklyNet, formatSignedUsd(weeklyNet)),
        periodLabel: "WEEKLY",
        metricLabel: "NET FLOW",
      },
      metric(
        largestLabel,
        largestMetricDay?.total.flowUsd ?? null,
        largestMetricDay
          ? formatSignedUsd(largestMetricDay.total.flowUsd)
          : "Pending",
      ),
      driverMetric(topIssuer, topIssuerShare),
      metric(
        "Since Launch",
        summary.totalFlow,
        formatSignedUsd(summary.totalFlow),
      ),
    ],
    series: {
      ...emptySeries(),
      bars: scopedWeekDays.map((day, index) => ({
        date: day.date,
        name: day.date,
        value: day.total.flowUsd || 0,
        magnitude: Math.abs(day.total.flowUsd || 0),
        valueLabel: formatSignedUsd(day.total.flowUsd || 0),
        isLatest: index === scopedWeekDays.length - 1,
        isLargest: day.date === largestDay?.date,
        sign: Number(day.total.flowUsd || 0) >= 0 ? "positive" : "negative",
      })),
      lines: [],
      cards: [
        {
          label: largestLabel,
          value: largestMetricDay
            ? formatSignedUsd(largestMetricDay.total.flowUsd)
            : "Pending",
          date: largestMetricDay?.date || null,
        },
        {
          label: "Top Driver",
          value: topIssuer?.name || "Pending",
          ticker: topIssuer?.ticker || null,
          amount: topIssuer?.value || null,
          share: topIssuerShare,
        },
        {
          label: "Since Launch",
          value: formatSignedUsd(summary.totalFlow),
          amount: summary.totalFlow,
        },
      ],
      tables: issuers,
    },
    insights: [
      `${asset} ETFs recorded ${formatSignedUsd(weeklyNet)} net flow over the last 5 completed trading sessions.`,
      topIssuer
        ? `${topIssuer.ticker} was the top weekly driver at roughly ${topIssuerShare}%.`
        : "Issuer detail is unavailable.",
      largestDay
        ? `${humanDate(largestDay.date)} was the ${largestLabel.toLowerCase()}.`
        : "",
    ],
    sourceUrl: flowResult.url,
    warnings: flowResult.data.warnings || [],
    metadata: {
      ...base(d, period).metadata,
      asset,
      view: "weekly",
      latestCompletedDate: summary.latestCompletedDate,
      completedDayCount: scopedWeekDays.length,
      hiddenIssuerCount: Math.max(0, allIssuers.length - issuers.length),
      weeklyPrimaryMetric: "WEEKLY / NET FLOW",
      weeklyPrimaryMetricParts: {
        periodLabel: "WEEKLY",
        metricLabel: "NET FLOW",
      },
      signedZeroBaseline: true,
      largestAbsoluteMoveDate: largestDay?.date || null,
      defaultExportFormat: "1200x1200",
    },
  };
}
export function buildBtcEtfMonthlyIssuerCard(
  d: DatasetRegistryItem,
  period: string,
  flowResult: any,
  price?: any,
  asset: "BTC" | "ETH" = "BTC",
) {
  const summary = summarizeEtf(flowResult.data.rows, asset);
  if (!summary.latestCompletedDate)
    throw new Error(
      asset === "ETH"
        ? "ETH ETF monthly report found no completed rows"
        : "BTC ETF monthly report found no completed rows",
    );
  const calendarMonth = new Date().toISOString().slice(0, 7);
  const latestMonth = summary.latestCompletedDate?.slice(0, 7) || calendarMonth;
  const month = summary.days.some((day) => day.date.startsWith(calendarMonth))
    ? calendarMonth
    : latestMonth;
  const monthDays = summary.days.filter((day) => day.date.startsWith(month));
  const monthlyNet = monthDays.reduce((a, d) => a + (d.total.flowUsd || 0), 0);
  const issuerMap = new Map<string, any>();
  for (const day of monthDays)
    for (const row of day.issuers.filter((r) => Number(r.flowUsd) !== 0)) {
      const g = issuerMap.get(row.ticker) || {
        name: row.issuer,
        ticker: row.ticker,
        value: 0,
        asset,
      };
      g.value += row.flowUsd || 0;
      issuerMap.set(row.ticker, g);
    }
  const allIssuers = [...issuerMap.values()]
    .filter((row) => Number(row.value) !== 0)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const issuers = allIssuers.slice(0, 5);
  if (!monthDays.length)
    throw new Error(
      asset === "ETH"
        ? "No completed current-month ETH ETF rows parsed"
        : "No completed current-month BTC ETF rows parsed",
    );
  if (!issuers.length)
    throw new Error(
      asset === "ETH"
        ? "No completed current-month ETH ETF issuer rows parsed"
        : "No completed current-month BTC ETF issuer rows parsed",
    );
  const topInflow =
    [...allIssuers]
      .filter((row) => Number(row.value) > 0)
      .sort((a, b) => b.value - a.value)[0] || null;
  const topOutflow =
    [...allIssuers]
      .filter((row) => Number(row.value) < 0)
      .sort((a, b) => a.value - b.value)[0] || null;
  const largestInflowDay =
    [...monthDays]
      .filter((day) => Number(day.total.flowUsd) > 0)
      .sort((a, b) => (b.total.flowUsd || 0) - (a.total.flowUsd || 0))[0] ||
    null;
  const largestOutflowDay =
    [...monthDays]
      .filter((day) => Number(day.total.flowUsd) < 0)
      .sort((a, b) => (a.total.flowUsd || 0) - (b.total.flowUsd || 0))[0] ||
    null;
  const smallestOutflowDay = !largestInflowDay
    ? [...monthDays].sort(
        (a, b) =>
          Math.abs(a.total.flowUsd || 0) - Math.abs(b.total.flowUsd || 0),
      )[0]
    : null;
  const inflowMetricDay = largestInflowDay || smallestOutflowDay;
  const inflowMetricLabel = largestInflowDay
    ? "Largest Inflow Day"
    : "Smallest Outflow";
  const latestDay = monthDays.at(-1);
  return {
    ...sourceSafeBase(
      d,
      period,
      asset === "ETH"
        ? "ETH ETF Monthly Flow Report"
        : "BTC ETF Monthly Flow Report",
      asset === "ETH"
        ? "Month-to-date capital movement across US spot Ethereum ETFs."
        : "Month-to-date capital movement across US spot Bitcoin ETFs.",
    ),
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: new Date().toISOString(),
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      {
        ...metric("Net Flow", monthlyNet, formatSignedUsd(monthlyNet)),
        periodLabel: "MONTHLY",
        metricLabel: "NET FLOW",
      },
      metric(
        inflowMetricLabel,
        inflowMetricDay?.total.flowUsd ?? null,
        inflowMetricDay
          ? formatSignedUsd(inflowMetricDay.total.flowUsd)
          : "Pending",
      ),
      metric(
        "Largest Outflow Day",
        largestOutflowDay?.total.flowUsd ?? null,
        largestOutflowDay
          ? formatSignedUsd(largestOutflowDay.total.flowUsd)
          : "Pending",
      ),
      metric(
        "Since Launch",
        summary.totalFlow,
        formatSignedUsd(summary.totalFlow),
      ),
    ],
    series: {
      ...emptySeries(),
      bars: monthDays.map((day) => ({
        date: day.date,
        name: day.date,
        value: day.total.flowUsd || 0,
        valueLabel: formatSignedUsd(day.total.flowUsd || 0),
        isLatest: day.date === latestDay?.date,
        isLargestInflow: day.date === largestInflowDay?.date,
        isLargestOutflow: day.date === largestOutflowDay?.date,
        showLabel:
          day.date === latestDay?.date ||
          day.date === largestInflowDay?.date ||
          day.date === largestOutflowDay?.date,
      })),
      lines: [],
      cards: [
        {
          label: inflowMetricLabel,
          date: inflowMetricDay?.date || null,
        },
        {
          label: "Largest Outflow Day",
          date: largestOutflowDay?.date || null,
        },
        {
          label: "Top Inflow Issuer",
          value: topInflow?.name || "None",
          ticker: topInflow?.ticker || null,
          amount: topInflow?.value || null,
        },
        {
          label: "Largest Outflow Issuer",
          value: topOutflow?.name || "None",
          ticker: topOutflow?.ticker || null,
          amount: topOutflow?.value || null,
        },
        {
          label: "Monthly Net Flow",
          value: formatSignedUsd(monthlyNet),
          amount: monthlyNet,
        },
        {
          label: "Since Launch",
          value: formatSignedUsd(summary.totalFlow),
          amount: summary.totalFlow,
        },
      ],
      tables: issuers,
    },
    insights: [
      `${asset} ETFs recorded ${formatSignedUsd(monthlyNet)} month-to-date.`,
      topOutflow
        ? `${topOutflow.ticker} posted the largest issuer outflow this month.`
        : "No issuer posted month-to-date outflows.",
      topInflow
        ? `${topInflow.ticker} leads issuer inflows this month.`
        : "No issuer posted month-to-date inflows.",
    ],
    sourceUrl: flowResult.url,
    warnings: flowResult.data.warnings || [],
    metadata: {
      ...base(d, period).metadata,
      asset,
      view: "monthly",
      month,
      latestCompletedDate: summary.latestCompletedDate,
      issuerSummaryRows: issuers.length,
      hiddenIssuerCount: Math.max(0, allIssuers.length - issuers.length),
      monthlyVisual: "mtd_signed_daily_flow_chart",
      monthlyPrimaryMetricParts: {
        periodLabel: "MONTHLY",
        metricLabel: "NET FLOW",
      },
      signedZeroBaseline: true,
      keyDays: {
        largestInflowDay: largestInflowDay?.date || null,
        largestOutflowDay: largestOutflowDay?.date || null,
        latestCompletedDay: latestDay?.date || null,
      },
      defaultExportFormat: "1200x1200",
    },
  };
}
async function buildEtfFlowSnapshot(
  d: DatasetRegistryItem,
  period: string,
  asset: "BTC" | "ETH",
) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const flowResult: any = await resultOrThrow(
      d.slug,
      "Farside",
      started,
      asset === "BTC" ? await fetchBtcEtfFlows() : await fetchEthEtfFlows(),
    );
    if (period === "weekly")
      return buildBtcEtfWeeklyCard(d, period, flowResult, undefined, asset);
    if (period === "monthly")
      return buildBtcEtfMonthlyIssuerCard(d, period, flowResult, undefined, asset);
    return buildBtcEtfDailyCard(d, period || "daily", flowResult, undefined, asset);
  });
}
/**
 * Chain Revenue Daily card. The card day is the newest UTC calendar day that
 * passes the completeness gate (usually yesterday). A day that DefiLlama is
 * still filling never reaches the card, so the site never shows a partial day.
 */
export function buildChainRevenueDailyCard(
  d: DatasetRegistryItem,
  period: string,
  result: { url?: string | null; warnings?: string[]; data: { chains: RevenueChain[]; days: RevenueDays; failed?: string[]; fetchedAt?: string } },
  now: Date = new Date(),
) {
  const { chains, days } = result.data;
  const latest = latestCompletedUtcDay(now);
  const latestAssessment = assessChainRevenueDay(days, latest);
  const assessment = latestAssessment.complete ? latestAssessment : latestCompleteChainRevenueDay(days, latest);
  if (!assessment) {
    throw new Error(`No complete DefiLlama chain revenue day on or before ${latest}. ${latestAssessment.message}`);
  }
  const ranking = rankChainRevenueDay(days, assessment.date, chains);
  if (ranking.rows.length < 10) {
    throw new Error(`Chain revenue ${assessment.date} has ${ranking.rows.length} chains with revenue; the card needs 10.`);
  }
  const leader = ranking.rows[0];
  const formattedTotal = formatChainRevenueAmount(ranking.total);
  const formattedLeaderShare = formatChainRevenueShare(leader.share);
  return {
    ...sourceSafeBase(
      d,
      period,
      "Chain Revenue",
      "Revenue captured by the blockchains themselves on the latest completed UTC day.",
    ),
    date: assessment.date,
    sourceLabel: "DefiLlama",
    exportFormats: ["1600x900" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: result.data.fetchedAt || new Date().toISOString(),
      source: "DefiLlama",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      metric("Total chain revenue", ranking.total, formattedTotal),
      metric(`#1 share · ${leader.name}`, leader.share, formattedLeaderShare),
      metric("Chains reporting", ranking.chainCount, String(ranking.chainCount)),
    ],
    series: {
      ...emptySeries(),
      bars: ranking.rows.map((row) => ({
        rank: row.rank,
        slug: row.slug,
        name: row.name,
        logo: row.logo,
        value: row.value,
        formattedValue: row.formattedValue,
        barPercent: row.barPercent,
        share: row.share,
      })),
    },
    insights: [
      `${ranking.chainCount} chains generated ${formattedTotal} in revenue on ${humanDate(assessment.date)}.`,
      `${leader.name} captured ${formattedLeaderShare} of all chain revenue.`,
    ],
    sourceUrl: result.url || null,
    warnings: [
      ...(result.warnings || []),
      ...(latestAssessment.complete ? [] : [latestAssessment.message]),
    ],
    metadata: {
      ...base(d, period).metadata,
      layout: "chain-revenue-daily",
      view: "daily",
      latestCompletedDate: assessment.date,
      totalRevenue: ranking.total,
      formattedTotal,
      chainCount: ranking.chainCount,
      leader: {
        slug: leader.slug,
        name: leader.name,
        logo: leader.logo,
        share: leader.share,
        formattedShare: formattedLeaderShare,
      },
      coverage: {
        date: assessment.date,
        complete: assessment.complete,
        chainCount: assessment.chainCount,
        threshold: assessment.threshold,
        priorDates: assessment.priorDates,
        priorCounts: assessment.priorCounts,
        priorTop: assessment.priorTop,
        missingPriorTop: assessment.missingPriorTop,
        message: assessment.message,
      },
      failedChains: result.data.failed || [],
      defaultExportFormat: "1536x1134",
    },
  };
}
async function buildChainRevenueDaily(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const result: any = await resultOrThrow(d.slug, "DefiLlama", started, await fetchChainRevenueDaily());
    return applyChainRevenueCardLogos(buildChainRevenueDailyCard(d, period, result), result.data.chains);
  });
}
/**
 * Weekly or monthly Chain Revenue card. Same v17 shell as the daily card.
 * Each chain's value is the sum of its dailyRevenue points. The period posts
 * only when every UTC day passes the daily completeness gate.
 */
export function buildChainRevenuePeriodCard(
  d: DatasetRegistryItem,
  period: string,
  kind: "weekly" | "monthly",
  result: { url?: string | null; warnings?: string[]; data: { chains: RevenueChain[]; days: RevenueDays; failed?: string[]; fetchedAt?: string } },
  now: Date = new Date(),
) {
  const { chains, days } = result.data;
  const range = kind === "weekly" ? lastCompletedUtcWeek(now) : lastCompletedUtcMonth(now);
  const prior = kind === "weekly" ? previousUtcWeek(range.start) : previousUtcMonth(range.start);
  const assessment = assessChainRevenuePeriod(days, range.start, range.end, now);
  if (!assessment.complete) throw new Error(assessment.message);
  const priorTotals = sumChainRevenue(days, prior.start, prior.end);
  const priorTop = topChainSlugs(priorTotals);
  const previousTotal = Object.values(priorTotals).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const ranking = rankChainRevenuePeriod(days, range.start, range.end, chains, priorTop);
  if (ranking.rows.length < 10) {
    throw new Error(`Chain revenue ${range.start} through ${range.end} has ${ranking.rows.length} chains with revenue; the card needs 10.`);
  }
  const copy = kind === "weekly" ? chainRevenueWeekCopy(range.start, range.end) : chainRevenueMonthCopy(range.start);
  const leader = ranking.rows[0];
  const formattedTotal = formatChainRevenueAmount(ranking.total);
  const formattedLeaderShare = formatChainRevenueShare(leader.share);
  const titleBadge = kind === "weekly" ? "7D" : "1M";
  const layout = kind === "weekly" ? "chain-revenue-weekly" : "chain-revenue-monthly";
  return {
    ...sourceSafeBase(d, period, "Chain Revenue", copy.subtitle),
    date: range.end,
    sourceLabel: "DefiLlama",
    exportFormats: ["1600x900" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: result.data.fetchedAt || new Date().toISOString(),
      source: "DefiLlama",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      metric("Total chain revenue", ranking.total, formattedTotal),
      metric(`#1 share · ${leader.name}`, leader.share, formattedLeaderShare),
      metric("Chains reporting", ranking.chainCount, String(ranking.chainCount)),
    ],
    series: {
      ...emptySeries(),
      bars: ranking.rows.map((row) => ({
        rank: row.rank,
        slug: row.slug,
        name: row.name,
        logo: row.logo,
        value: row.value,
        formattedValue: row.formattedValue,
        barPercent: row.barPercent,
        share: row.share,
        rankChange: row.rankChange,
      })),
    },
    insights: [
      `${ranking.chainCount} chains generated ${formattedTotal} in revenue for ${copy.panelDay} ${copy.panelYear}.`,
      `${leader.name} captured ${formattedLeaderShare} of all chain revenue.`,
    ],
    sourceUrl: result.url || null,
    warnings: result.warnings || [],
    metadata: {
      ...base(d, period).metadata,
      layout,
      view: kind,
      titleBadge,
      periodStart: range.start,
      periodEnd: range.end,
      priorPeriodStart: prior.start,
      priorPeriodEnd: prior.end,
      panelDay: copy.panelDay,
      panelYear: copy.panelYear,
      latestCompletedDate: range.end,
      totalRevenue: ranking.total,
      previousTotal,
      formattedTotal,
      chainCount: ranking.chainCount,
      leader: {
        slug: leader.slug,
        name: leader.name,
        logo: leader.logo,
        share: leader.share,
        formattedShare: formattedLeaderShare,
      },
      coverage: {
        start: assessment.start,
        end: assessment.end,
        complete: assessment.complete,
        dates: assessment.dates,
        incompleteDates: assessment.incompleteDates,
        message: assessment.message,
      },
      failedChains: result.data.failed || [],
      defaultExportFormat: "1536x1134",
    },
  };
}
async function fetchJsonStablecoin(url: string, options?: { timeoutMs?: number; retries?: number }) {
  const timeoutMs = options?.timeoutMs ?? 30_000;
  const retries = options?.retries ?? 2;
  let last: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return await response.json();
    } catch (error) {
      last = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(`Stablecoin fetch failed: ${url}`);
}

function buildStablecoinSupplySnapshot(
  d: DatasetRegistryItem,
  period: string,
  kind: StablecoinPeriodKind,
  history: StablecoinHistory,
  now: Date,
) {
  const ranking = rankStablecoinPeriod(history, kind, now);
  const range = periodRange(kind, now);
  const prior = priorPeriodRange(kind, range.start);
  const copy = kind === "weekly" ? stablecoinWeekCopy(range.start, range.end) : stablecoinMonthCopy(range.start);
  const titleBadge = kind === "weekly" ? "7D" : "1M";
  const layout = kind === "weekly" ? "stablecoin-supply-weekly" : "stablecoin-supply-monthly";
  const totalUp = ranking.totalChange > 0;
  const caption = buildStablecoinSupplyCaption({
    kind,
    start: range.start,
    end: range.end,
    total: ranking.total,
    previousTotal: ranking.previousTotal,
    highlight: ranking.highlight,
    newcomers: ranking.newcomers,
    ranksUnchanged: ranking.ranksUnchanged,
  }, createChainMention());
  return {
    ...sourceSafeBase(d, period, "Stablecoin Supply by Chain", copy.subtitle),
    date: range.end,
    sourceLabel: "DefiLlama",
    exportFormats: ["1600x900" as const],
    status: "active" as const,
    freshness: {
      status: "fresh" as const,
      lastUpdatedAt: history.fetchedAt,
      source: "DefiLlama",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [
      metric("Total stablecoin supply", ranking.total, formatSupplyCompact(ranking.total)),
      metric(ranking.highlight.kind === "gain" ? "Biggest gain" : "Biggest loss", ranking.highlight.change, ranking.highlight.formattedChange),
      metric("Chains reporting", ranking.chainCount, String(ranking.chainCount)),
    ],
    series: {
      ...emptySeries(),
      bars: ranking.rows.map((row) => ({
        rank: row.rank,
        slug: row.slug,
        name: row.name,
        logo: row.logo,
        value: row.value,
        formattedValue: row.formattedValue,
        formattedPercent: row.formattedPercent,
        percentValue: row.percentValue,
        change: row.change,
        rankChange: row.rankChange,
      })),
    },
    insights: [caption],
    sourceUrl: history.url,
    warnings: history.failed.length ? [`Stablecoin charts failed for ${history.failed.slice(0, 5).join(", ")}.`] : [],
    metadata: {
      ...base(d, period).metadata,
      layout,
      view: kind,
      titleBadge,
      periodStart: range.start,
      periodEnd: range.end,
      priorPeriodStart: prior.start,
      priorPeriodEnd: prior.end,
      close: ranking.assessment.close,
      previousClose: ranking.assessment.previousClose,
      panelDay: copy.panelDay,
      panelYear: copy.panelYear,
      latestCompletedDate: range.end,
      totalSupply: ranking.total,
      previousTotal: ranking.previousTotal,
      totalChange: ranking.totalChange,
      formattedTotal: formatSupplyCompact(ranking.total),
      formattedTotalChange: formatSupplyCompact(ranking.totalChange),
      formattedTotalPercent: formatSignedSupplyPercent(ranking.totalChange, ranking.previousTotal),
      totalDirection: totalUp ? "up" : "down",
      chainCount: ranking.chainCount,
      highlightKind: ranking.highlight.kind,
      formattedHighlight: ranking.highlight.formattedChange,
      newcomers: ranking.newcomers,
      ranksUnchanged: ranking.ranksUnchanged,
      caption,
      leader: {
        slug: ranking.highlight.slug,
        name: ranking.highlight.name,
        logo: ranking.highlight.logo,
      },
      coverage: {
        start: ranking.assessment.start,
        end: ranking.assessment.end,
        complete: ranking.assessment.complete,
        message: ranking.assessment.message,
      },
      failedChains: history.failed,
      defaultExportFormat: "1536x1134",
    },
  };
}

async function buildStablecoinSupplyPeriod(d: DatasetRegistryItem, period: string, kind: StablecoinPeriodKind, now = new Date()) {
  return withFallback(d, period, async () => {
    const history = await fetchStablecoinHistory(fetchJsonStablecoin as FetchJson);
    const card = buildStablecoinSupplySnapshot(d, period, kind, history, now);
    return applyChainRevenueCardLogos(
      card,
      history.chains.map((chain) => ({ slug: chain.slug, name: chain.rawName, logoKey: chain.logoKey })),
    );
  });
}

async function buildChainRevenueWeekly(d: DatasetRegistryItem, period: string, now = new Date()) {
  return withFallback(d, period, async () => {
    const result: any = await resultOrThrow(
      d.slug,
      "DefiLlama",
      now.toISOString(),
      await fetchChainRevenueDaily(now, CHAIN_REVENUE_WEEK_KEEP_DAYS),
    );
    return applyChainRevenueCardLogos(buildChainRevenuePeriodCard(d, period, "weekly", result, now), result.data.chains);
  });
}
async function buildChainRevenueMonthly(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const now = new Date();
    const result: any = await resultOrThrow(
      d.slug,
      "DefiLlama",
      now.toISOString(),
      await fetchChainRevenueDaily(now, CHAIN_REVENUE_MONTH_KEEP_DAYS),
    );
    return applyChainRevenueCardLogos(buildChainRevenuePeriodCard(d, period, "monthly", result, now), result.data.chains);
  });
}
async function buildProtocolRevenueCardSnapshot(
  d: DatasetRegistryItem,
  period: string,
  kind: ProtocolRevenueKind,
  now = new Date(),
) {
  return withFallback(d, period, async () => {
    const history = await fetchProtocolRevenueHistory((url, options) => fetchJson(url, options), { now });
    const ranking = rankProtocolRevenuePeriod(history, kind, now);
    const copy = protocolRevenueCopy(kind, ranking.range.start, ranking.range.end);
    const caption = buildProtocolRevenueCaption({
      kind,
      start: ranking.range.start,
      end: ranking.range.end,
      total: ranking.total,
      previousTotal: ranking.previousTotal,
      protocolCount: ranking.protocolCount,
      rows: ranking.rows,
      priorLeader: ranking.priorLeader,
      tether: ranking.issuers.tether.value,
      circle: ranking.issuers.circle.value,
    });
    const card = {
      ...sourceSafeBase(d, period, "Protocol Revenue", copy.subtitle),
      date: ranking.range.end,
      sourceLabel: "DefiLlama",
      exportFormats: ["1600x900" as const],
      status: "active" as const,
      freshness: {
        status: "fresh" as const,
        lastUpdatedAt: history.fetchedAt,
        source: "DefiLlama",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Total protocol revenue", ranking.total, formatProtocolRevenueAmount(ranking.total)),
        metric(`#1 share · ${ranking.leader.name}`, ranking.leader.share, formatProtocolRevenueShare(ranking.leader.share)),
        metric("Protocols reporting", ranking.protocolCount, String(ranking.protocolCount)),
      ],
      series: {
        ...emptySeries(),
        bars: [
          ...ranking.rows.map((row) => ({ ...row })),
          { rank: 11, slug: "tether", name: "Tether", logo: ranking.issuers.tether.logo, value: ranking.issuers.tether.value, formattedValue: ranking.issuers.tether.formattedValue, barPercent: 0, share: 0 },
          { rank: 12, slug: "circle", name: "Circle", logo: ranking.issuers.circle.logo, value: ranking.issuers.circle.value, formattedValue: ranking.issuers.circle.formattedValue, barPercent: 0, share: 0 },
        ],
      },
      insights: [caption],
      sourceUrl: history.url,
      warnings: [],
      metadata: {
        ...base(d, period).metadata,
        layout: `protocol-revenue-${kind}`,
        view: kind,
        titleBadge: copy.titleBadge,
        periodStart: ranking.range.start,
        periodEnd: ranking.range.end,
        panelDay: copy.panelDay,
        panelYear: copy.panelYear,
        latestCompletedDate: ranking.range.end,
        totalRevenue: ranking.total,
        previousTotal: ranking.previousTotal,
        formattedTotal: formatProtocolRevenueAmount(ranking.total),
        protocolCount: ranking.protocolCount,
        caption,
        leader: {
          slug: ranking.leader.slug,
          name: ranking.leader.name,
          logo: ranking.leader.logo,
          share: ranking.leader.share,
          formattedShare: formatProtocolRevenueShare(ranking.leader.share),
        },
        issuers: ranking.issuers,
        coverage: ranking.assessment,
        defaultExportFormat: "1536x1134",
      },
    };
    const withLogos = await applyChainRevenueCardLogos(
      card,
      [
        ...ranking.scan.map((entity) => ({
          slug: entity.slug,
          name: entity.name,
          logoKey: entity.slug,
          fallbackLogo: entity.logo,
        })),
        {
          slug: ranking.issuers.tether.slug,
          name: "Tether",
          logoKey: "tether",
          fallbackLogo: ranking.issuers.tether.logo,
        },
        {
          slug: ranking.issuers.circle.slug,
          name: "Circle",
          logoKey: "circle",
          fallbackLogo: ranking.issuers.circle.logo,
        },
      ],
    );
    const issuerLogo = (slug: string, fallback: string) =>
      (withLogos.series?.bars || []).find((row: { slug?: string }) => row.slug === slug)?.logo || fallback;
    return {
      ...withLogos,
      series: {
        ...withLogos.series,
        bars: (withLogos.series?.bars || []).filter((row: { slug?: string }) => row.slug !== "tether" && row.slug !== "circle"),
      },
      metadata: {
        ...withLogos.metadata,
        issuers: {
          tether: { ...ranking.issuers.tether, logo: issuerLogo("tether", ranking.issuers.tether.logo) },
          circle: { ...ranking.issuers.circle, logo: issuerLogo("circle", ranking.issuers.circle.logo) },
        },
      },
    };
  });
}

async function buildChainRevenueYearly(d: DatasetRegistryItem, period: string, now = new Date()) {
  return withFallback(d, period, async () => {
    const result: any = await resultOrThrow(
      d.slug,
      "DefiLlama",
      now.toISOString(),
      await fetchChainRevenueDaily(now, CHAIN_REVENUE_YEAR_KEEP_DAYS),
    );
    const range = chainRevenueYearRange(now);
    const prior = previousChainRevenueYear(range.start);
    const assessment = assessChainRevenueYear(result.data.days, range.start, range.end, now);
    if (!assessment.complete) throw new Error(assessment.message);
    const ranking = rankChainRevenueYear(
      result.data.days,
      range.start,
      range.end,
      result.data.chains,
      priorYearTopSlugs(result.data.days, range.start),
    );
    if (ranking.rows.length < 10) throw new Error(`Chain revenue ${range.year} has ${ranking.rows.length} chains; the card needs 10.`);
    const previousTotal = Object.values(sumChainRevenue(result.data.days, prior.start, prior.end)).reduce(
      (sum, value) => sum + (Number(value) || 0),
      0,
    );
    const caption = buildChainRevenueYearlyCaption({
      year: range.year,
      total: ranking.total,
      previousTotal,
      chainCount: ranking.chainCount,
      rows: ranking.rows,
    });
    const card = {
      ...sourceSafeBase(d, period, "Chain Revenue", `Protocol revenue captured by blockchains, ${range.year}.`),
      date: range.end,
      sourceLabel: "DefiLlama",
      exportFormats: ["1600x900" as const],
      status: "active" as const,
      freshness: {
        status: "fresh" as const,
        lastUpdatedAt: result.data.fetchedAt || now.toISOString(),
        source: "DefiLlama",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Total chain revenue", ranking.total, ranking.formattedTotal),
        metric(`#1 share · ${ranking.rows[0].name}`, ranking.rows[0].share, ranking.formattedLeaderShare),
        metric("Chains reporting", ranking.chainCount, String(ranking.chainCount)),
      ],
      series: { ...emptySeries(), bars: ranking.rows },
      insights: [caption],
      sourceUrl: result.url || null,
      warnings: result.warnings || [],
      metadata: {
        ...base(d, period).metadata,
        layout: "chain-revenue-yearly",
        view: "yearly",
        titleBadge: "1Y",
        periodStart: range.start,
        periodEnd: range.end,
        panelDay: range.year,
        panelYear: "FULL YEAR",
        latestCompletedDate: range.end,
        totalRevenue: ranking.total,
        previousTotal,
        formattedTotal: ranking.formattedTotal,
        chainCount: ranking.chainCount,
        caption,
        leader: {
          slug: ranking.rows[0].slug,
          name: ranking.rows[0].name,
          logo: ranking.rows[0].logo,
          share: ranking.rows[0].share,
          formattedShare: ranking.formattedLeaderShare,
        },
        coverage: assessment,
        defaultExportFormat: "1536x1134",
      },
    };
    return applyChainRevenueCardLogos(card, result.data.chains);
  });
}

async function buildStablecoinSupplyYearly(d: DatasetRegistryItem, period: string, now = new Date()) {
  return withFallback(d, period, async () => {
    const history = await fetchStablecoinHistory(fetchJsonStablecoin as FetchJson);
    const ranking = rankStablecoinYear(history, now);
    const caption = buildStablecoinSupplyYearlyCaption({
      year: ranking.assessment.year,
      total: ranking.total,
      previousTotal: ranking.previousTotal,
      totalChange: ranking.totalChange,
      highlight: { ...ranking.highlight, value: ranking.rows.find((row) => row.slug === ranking.highlight.slug)?.value || 0 },
      rows: ranking.rows,
    });
    const card = {
      ...sourceSafeBase(
        d,
        period,
        "Stablecoin Supply by Chain",
        `Stablecoin supply sitting on each blockchain, ${ranking.assessment.year}.`,
      ),
      date: ranking.assessment.end,
      sourceLabel: "DefiLlama",
      exportFormats: ["1600x900" as const],
      status: "active" as const,
      freshness: {
        status: "fresh" as const,
        lastUpdatedAt: history.fetchedAt,
        source: "DefiLlama",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Total stablecoin supply", ranking.total, formatSupplyCompact(ranking.total)),
        metric("Biggest gain", ranking.highlight.change, ranking.highlight.formattedChange),
        metric("Chains reporting", ranking.chainCount, String(ranking.chainCount)),
      ],
      series: { ...emptySeries(), bars: ranking.rows },
      insights: [caption],
      sourceUrl: history.url,
      warnings: history.failed.length ? [`Stablecoin charts failed for ${history.failed.slice(0, 5).join(", ")}.`] : [],
      metadata: {
        ...base(d, period).metadata,
        layout: "stablecoin-supply-yearly",
        view: "yearly",
        titleBadge: "1Y",
        periodStart: ranking.assessment.start,
        periodEnd: ranking.assessment.end,
        panelDay: ranking.assessment.year,
        panelYear: "FULL YEAR",
        latestCompletedDate: ranking.assessment.end,
        totalSupply: ranking.total,
        previousTotal: ranking.previousTotal,
        totalChange: ranking.totalChange,
        formattedTotal: formatSupplyCompact(ranking.total),
        formattedTotalChange: formatSupplyCompact(ranking.totalChange),
        formattedTotalPercent: formatSignedSupplyPercent(ranking.totalChange, ranking.previousTotal),
        totalDirection: ranking.totalChange > 0 ? "up" : "down",
        chainCount: ranking.chainCount,
        highlightKind: ranking.highlight.kind,
        formattedHighlight: ranking.highlight.formattedChange,
        caption,
        leader: {
          slug: ranking.highlight.slug,
          name: ranking.highlight.name,
          logo: ranking.highlight.logo,
        },
        coverage: ranking.assessment,
        defaultExportFormat: "1536x1134",
      },
    };
    return applyChainRevenueCardLogos(
      card,
      history.chains.map((chain) => ({ slug: chain.slug, name: chain.rawName, logoKey: chain.logoKey })),
    );
  });
}

async function buildBtcEthYearlySplit(d: DatasetRegistryItem, period: string, now = new Date()) {
  return withFallback(d, period, async () => {
    const started = now.toISOString();
    const [btcRaw, ethRaw] = await Promise.all([fetchBtcEtfFlows(), fetchEthEtfFlows()]);
    const [btc, eth] = await Promise.all([
      resultOrThrow(d.slug, "Farside", started, btcRaw),
      resultOrThrow(d.slug, "Farside", started, ethRaw),
    ]);
    const model = buildYearlyPanels((btc as any).data?.rows || [], (eth as any).data?.rows || [], now);
    if (!model.panels) throw new Error(model.decision.message);
    const present = (panel: (typeof model.panels)[number]) => ({
      asset: panel.asset,
      periodLabel: panel.periodLabel,
      metricLabel: panel.metricLabel,
      netFlow: panel.netFlow,
      formattedNet: formatFlowCardAmount(panel.netFlow),
      priorYear:
        panel.priorYear == null
          ? null
          : { label: panel.priorYearLabel, value: panel.priorYear, formattedValue: formatFlowCardAmount(panel.priorYear) },
      cumulative: panel.cumulative,
      formattedCumulative: formatFlowCardAmount(panel.cumulative),
      quarters: panel.quarters.map((quarter) => ({
        ...quarter,
        formattedValue: formatFlowWholeMillions(quarter.value),
      })),
      issuers: panel.issuers.map((row) => ({ ...row, formattedValue: formatFlowWholeMillions(row.value) })),
    });
    const [btcPanel, ethPanel] = model.panels.map(present);
    const standout = [...(ethPanel.issuers || []), ...(btcPanel.issuers || [])]
      .filter((row) => Number(row.value) > 0)
      .sort((a, b) => Number(b.value) - Number(a.value))[0] || null;
    const caption = buildBtcEthEtfYearlyCaption({
      year: model.decision.year,
      priorYear: String(Number(model.decision.year) - 1),
      btcNet: btcPanel.netFlow,
      ethNet: ethPanel.netFlow,
      priorBtcNet: btcPanel.priorYear?.value || 0,
      priorEthNet: ethPanel.priorYear?.value || 0,
      btcQ3: btcPanel.quarters[2]?.value || 0,
      ethQ3: ethPanel.quarters[2]?.value || 0,
      btcQ4: btcPanel.quarters[3]?.value || 0,
      ethQ4: ethPanel.quarters[3]?.value || 0,
      standout,
    });
    return {
      ...sourceSafeBase(d, period, "ETF Yearly Flowboard", "Full-year capital movement across US spot Bitcoin and Ethereum ETFs."),
      sourceLabel: "Farside",
      exportFormats: ["1600x900" as const],
      status: "active" as const,
      freshness: {
        status: "fresh" as const,
        lastUpdatedAt: now.toISOString(),
        source: "Farside",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("BTC net flow", btcPanel.netFlow, btcPanel.formattedNet),
        metric("ETH net flow", ethPanel.netFlow, ethPanel.formattedNet),
      ],
      series: { ...emptySeries(), cards: [btcPanel, ethPanel] },
      insights: [caption],
      sourceUrl: btc.url || eth.url || null,
      warnings: [...((btc as any).data?.warnings || []), ...((eth as any).data?.warnings || [])],
      metadata: {
        ...base(d, period).metadata,
        layout: "btc-eth-yearly-split",
        view: "yearly",
        year: model.decision.year,
        periodStart: model.decision.start,
        periodEnd: model.decision.end,
        caption,
        coverage: model.decision,
        defaultExportFormat: "1536x1134",
      },
    };
  });
}

async function buildBtcEthWeeklySplit(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const [btcRaw, ethRaw] = await Promise.all([
      fetchBtcEtfFlows(),
      fetchEthEtfFlows(),
    ]);
    const [btc, eth] = await Promise.all([
      resultOrThrow(d.slug, "Farside", started, btcRaw),
      resultOrThrow(d.slug, "Farside", started, ethRaw),
    ]);
    return buildBtcEthEtfWeeklyCard(d, period, btc, eth);
  });
}
async function buildBtcEthMonthlySplit(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const [btcRaw, ethRaw] = await Promise.all([
      fetchBtcEtfFlows(),
      fetchEthEtfFlows(),
    ]);
    const [btc, eth] = await Promise.all([
      resultOrThrow(d.slug, "Farside", started, btcRaw),
      resultOrThrow(d.slug, "Farside", started, ethRaw),
    ]);
    return buildBtcEthEtfMonthlyCard(d, period, btc, eth);
  });
}
async function buildBtcEthDailySplit(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const [btcRaw, ethRaw] = await Promise.all([
      fetchBtcEtfFlows(),
      fetchEthEtfFlows(),
    ]);
    const [btc, eth] = await Promise.all([
      resultOrThrow(d.slug, "Farside", started, btcRaw),
      resultOrThrow(d.slug, "Farside", started, ethRaw),
    ]);
    const sessionDate = /^\d{4}-\d{2}-\d{2}$/.test(String(process.env.ETF_DAILY_SESSION || "").trim())
      ? String(process.env.ETF_DAILY_SESSION).trim()
      : null;
    return buildBtcEthEtfDailyCard(d, period, btc, eth, sessionDate);
  });
}
async function buildBtcEth(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const btc: any = await resultOrThrow(
      d.slug,
      "Farside",
      started,
      await fetchBtcEtfFlows(),
    );
    const eth: any = await resultOrThrow(
      d.slug,
      "Farside",
      started,
      await fetchEthEtfFlows(),
    );
    const b = summarizeEtf(btc.data.rows, "BTC");
    const e = summarizeEtf(eth.data.rows, "ETH");
    const winner = b.weekly >= e.weekly ? "BTC" : "ETH";
    return {
      ...base(d, period),
      status: "active",
      freshness: {
        status: "fresh",
        lastUpdatedAt: new Date().toISOString(),
        source: "Farside Investors",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Weekly winner", winner, winner),
        metric("BTC weekly flow", b.weekly, formatSignedUsd(b.weekly)),
        metric("ETH weekly flow", e.weekly, formatSignedUsd(e.weekly)),
      ],
      series: {
        ...emptySeries(),
        bars: [
          { name: "BTC 5D", value: b.five },
          { name: "ETH 5D", value: e.five },
          { name: "BTC 20D", value: b.twenty },
          { name: "ETH 20D", value: e.twenty },
        ],
        lines: [
          ...b.totals.map((r, i) => ({
            date: r.date,
            btc: r.flowUsd,
            cumulativeBtc: b.cumulative[i],
          })),
          ...e.totals.map((r, i) => ({
            date: r.date,
            eth: r.flowUsd,
            cumulativeEth: e.cumulative[i],
          })),
        ],
        cards: [
          {
            asset: "BTC",
            weekly: b.weekly,
            monthly: b.monthly,
            cumulative: b.totalFlow,
            rolling5d: b.five,
            rolling20d: b.twenty,
          },
          {
            asset: "ETH",
            weekly: e.weekly,
            monthly: e.monthly,
            cumulative: e.totalFlow,
            rolling5d: e.five,
            rolling20d: e.twenty,
          },
        ],
      },
      insights: [
        `${winner} leads the latest five-session ETF flow battle.`,
        `BTC cumulative net flow is ${formatSignedUsd(b.totalFlow)}.`,
        `ETH cumulative net flow is ${formatSignedUsd(e.totalFlow)}.`,
      ],
      sourceUrl: btc.url,
      metadata: { ...base(d, period).metadata, winner },
    };
  });
}
async function buildIssuerMonthly(d: DatasetRegistryItem, period: string) {
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const btc: any = await resultOrThrow(
      d.slug,
      "Farside",
      started,
      await fetchBtcEtfFlows(),
    );
    const eth: any = await resultOrThrow(
      d.slug,
      "Farside",
      started,
      await fetchEthEtfFlows(),
    );
    const month = new Date().toISOString().slice(0, 7);
    const grouped = new Map<string, any>();
    for (const row of [...btc.data.rows, ...eth.data.rows].filter(
      (r) => !r.isTotal && r.flowUsd != null && r.date.startsWith(month),
    )) {
      const key = `${row.asset}-${row.issuer}`;
      const g = grouped.get(key) || {
        name: row.issuer,
        issuer: row.issuer,
        asset: row.asset,
        value: 0,
      };
      g.value += row.flowUsd || 0;
      grouped.set(key, g);
    }
    const rows = [...grouped.values()].sort(
      (a, b) => Math.abs(b.value) - Math.abs(a.value),
    );
    if (!rows.length)
      throw new Error("No current-month ETF issuer flow rows parsed");
    return {
      ...base(d, period),
      status: "active",
      freshness: {
        status: "fresh",
        lastUpdatedAt: new Date().toISOString(),
        source: "Farside Investors",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Issuer rows", rows.length, String(rows.length)),
        metric(
          "Largest monthly net flow",
          rows[0].value,
          formatSignedUsd(rows[0].value),
        ),
      ],
      series: { ...emptySeries(), bars: rows.slice(0, 15), tables: rows },
      insights: [
        `${rows[0].issuer} has the largest absolute month-to-date ETF issuer flow.`,
        `BTC and ETH issuers are grouped separately when feasible.`,
        `Monthly aggregation uses parsed daily Farside flow rows.`,
      ],
      sourceUrl: btc.url,
      metadata: { ...base(d, period).metadata, month },
    };
  });
}
async function buildDuneStablecoin(d: DatasetRegistryItem, period: string) {
  const miss = d.requiredEnv.filter((k) => !process.env[k]);
  if (miss.length)
    return {
      ...base(d, period),
      status: "source_config_required" as const,
      freshness: {
        status: "source_config_required" as const,
        lastUpdatedAt: null,
        source: "Dune",
        fallbackUsed: false,
        missingConfig: miss,
        message:
          "Dune API key and latest-result query id are required; page loads never execute Dune queries.",
      },
      insights: [
        "Configure Dune credentials, then run a scheduled or manual refresh to persist the latest result.",
      ],
    };
  return withFallback(d, period, async () => {
    const started = new Date().toISOString();
    const result: any = await resultOrThrow(
      d.slug,
      "Dune",
      started,
      await fetchStablecoinNetTransfersLatest(),
    );
    const rows = result.data.sort(
      (a: any, b: any) => Math.abs(b.net_flow) - Math.abs(a.net_flow),
    );
    const total = rows.reduce((a: any, r: any) => a + r.net_flow, 0);
    return {
      ...base(d, period),
      status: "active",
      freshness: {
        status: "fresh",
        lastUpdatedAt: new Date().toISOString(),
        source: "Dune latest result",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Net flow", total, formatSignedUsd(total)),
        metric(
          "Top inflow chain",
          rows[0]?.chain || "N/A",
          rows[0]?.chain || "N/A",
        ),
      ],
      series: {
        ...emptySeries(),
        bars: rows.map((r: any) => ({
          name: r.chain,
          value: r.net_flow,
          ...r,
        })),
        tables: rows,
      },
      insights: [
        `Tracked chains show ${formatSignedUsd(total)} net stablecoin movement.`,
        "Dune latest-result is read only during refresh, not executed on page load.",
      ],
      sourceUrl: result.url,
      metadata: {
        ...base(d, period).metadata,
        rowsFetched: result.rowsFetched,
      },
    };
  });
}
function configSnapshot(
  d: DatasetRegistryItem,
  period: string,
  message: string,
  missing = d.requiredEnv.filter((k) => !process.env[k]),
): ChartSnapshot {
  return {
    ...base(d, period),
    status: (d.status === "disabled"
      ? "disabled"
      : "source_config_required") as DatasetStatus,
    freshness: {
      status: (d.status === "disabled"
        ? "manual_review_required"
        : "source_config_required") as
        | "manual_review_required"
        | "source_config_required",
      lastUpdatedAt: null,
      source: d.primarySource,
      fallbackUsed: false,
      missingConfig: missing,
      message,
    },
    warnings: [message],
    insights: [
      message,
      d.notes || "No fake or placeholder data is emitted for this dataset.",
    ],
  };
}
async function buildEuBtcEthEtp(d: DatasetRegistryItem, period: string, now: Date = new Date()) {
  return withFallback(d, period, async () => {
    const board = await loadEuBtcEthEtpBoard(now);
    const panels = board.panels.map((panel: any) => ({
      ...panel,
      funds: (panel.funds || []).map((row: any) => ({ ...row, value: row.flow })),
    }));
    return {
      ...sourceSafeBase(
        d,
        period,
        "BTC + ETH ETP Weekly Flowboard",
        "Weekly capital movement across tracked European Bitcoin and Ethereum ETPs.",
      ),
      sourceLabel: "Issuers",
      status: "active" as const,
      freshness: {
        status: "fresh" as const,
        lastUpdatedAt: new Date().toISOString(),
        source: "Issuers",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: panels.map((panel: any) => metric(`${panel.asset} net flow`, panel.netFlow, panel.formattedNet)),
      series: {
        ...emptySeries(),
        cards: [{ ...board, panels }],
      },
      insights: [
        `European Bitcoin and Ethereum ETPs for ${board.periodLabel}.`,
      ],
      warnings: [],
      metadata: {
        ...base(d, period).metadata,
        layout: "eu-btc-eth-etp-weekly",
        chartType: "eu_btc_eth_etp_weekly",
        view: "weekly",
        weekStart: board.monday,
        weekEnd: board.friday,
        captionRange: board.periodLabel,
      },
    };
  });
}
async function buildAltcoinEtp(d: DatasetRegistryItem, period: string, now: Date = new Date()) {
  return withFallback(d, period, async () => {
    const board = await loadAltcoinEtpBoard(now);
    return {
      ...sourceSafeBase(
        d,
        period,
        "Altcoin ETP Flowboard",
        "Weekly capital movement across European altcoin ETPs.",
      ),
      sourceLabel: "Issuers",
      status: "active" as const,
      freshness: {
        status: "fresh" as const,
        lastUpdatedAt: new Date().toISOString(),
        source: "Issuers",
        fallbackUsed: false,
        missingConfig: [],
        message: null,
      },
      headlineMetrics: [
        metric("Net flow", board.net, board.formattedNet),
        metric("Inflow", board.inflows, board.formattedIn),
        metric("Outflow", board.outflows, board.formattedOut),
      ],
      series: {
        ...emptySeries(),
        cards: [board],
        tables: board.rows,
      },
      insights: [
        `European altcoin ETPs recorded ${board.formattedNet} for ${board.periodLabel}.`,
      ],
      warnings: board.warnings || [],
      metadata: {
        ...base(d, period).metadata,
        layout: "altcoin-etp-weekly",
        chartType: "altcoin_etp_flowboard",
        weekStart: board.monday,
        weekEnd: board.friday,
        prior: board.prior,
      },
    };
  });
}
export async function buildChartSnapshot(
  slug: string,
  period?: string,
  options?: { persist?: boolean; now?: Date },
): Promise<ChartSnapshot | null> {
  if (options?.persist === false) {
    return withoutSnapshotWrites(() => buildChartSnapshot(slug, period, { now: options.now }));
  }
  const d = datasetRegistry.find((x) => x.slug === slug);
  if (!d) return null;
  const p = period || d.defaultPeriod;
  switch (slug) {
    case "chain-revenue-league":
      return buildDefillamaLeaderboard(
        {
          ...d,
          name: "Chain Fees League",
          description:
            "Top chains by network-level fees from DefiLlama chain breakdowns; protocol revenue is excluded.",
          requiredFields: ["chain", "fees_24h", "fees_7d", "fees_30d"],
        },
        p,
        fetchChainRevenue,
        "chain fees",
      );
    case "chain-stablecoin-supply":
      return buildStablecoinSupply(d, p);
    case "dex-volume-by-chain":
      return buildDefillamaLeaderboard(
        d,
        p,
        fetchDexVolumeByChain,
        "DEX chain volume",
      );
    case "protocol-revenue-league":
      return buildDefillamaLeaderboard(
        d,
        p,
        fetchProtocolRevenue,
        "protocol revenue",
      );
    case "dex-protocol-volume":
      return buildDefillamaLeaderboard(
        d,
        p,
        fetchDexProtocols,
        "DEX protocol volume",
      );
    case "perp-protocol-volume-oi":
      return buildDefillamaLeaderboard(
        d,
        p,
        fetchPerpProtocols,
        "perp protocol activity",
      );
    case "cex-transparency":
      return buildDefillamaLeaderboard(
        d,
        p,
        fetchCexTransparency,
        "exchange reserves",
      );
    case "chain-revenue-daily":
      return buildChainRevenueDaily(d, p);
    case "chain-revenue-weekly":
      return buildChainRevenueWeekly(d, p, options?.now);
    case "chain-revenue-monthly":
      return buildChainRevenueMonthly(d, p);
    case "chain-revenue-yearly":
      return buildChainRevenueYearly(d, p, options?.now);
    case "chain-stablecoin-supply-weekly":
      return buildStablecoinSupplyPeriod(d, p, "weekly", options?.now);
    case "chain-stablecoin-supply-monthly":
      return buildStablecoinSupplyPeriod(d, p, "monthly", options?.now);
    case "chain-stablecoin-supply-yearly":
      return buildStablecoinSupplyYearly(d, p, options?.now);
    case "protocol-revenue-weekly":
      return buildProtocolRevenueCardSnapshot(d, p, "weekly", options?.now);
    case "protocol-revenue-monthly":
      return buildProtocolRevenueCardSnapshot(d, p, "monthly", options?.now);
    case "protocol-revenue-yearly":
      return buildProtocolRevenueCardSnapshot(d, p, "yearly", options?.now);
    case "btc-etf-flowboard":
      return buildEtfFlowSnapshot(d, p, "BTC");
    case "btc-eth-etf-daily-flowboard":
      return buildBtcEthDailySplit(d, p);
    case "altcoin-etp-flowboard":
      return buildAltcoinEtp(d, p, options?.now);
    case "eu-btc-eth-etp-weekly-flowboard":
      return buildEuBtcEthEtp(d, p, options?.now);
    case "btc-eth-etf-weekly-flowboard":
      return buildBtcEthWeeklySplit(d, p);
    case "btc-eth-etf-monthly-flowboard":
      return buildBtcEthMonthlySplit(d, p);
    case "btc-eth-etf-yearly-flowboard":
      return buildBtcEthYearlySplit(d, p, options?.now);
    case "eth-etf-flowboard":
      return buildEtfFlowSnapshot(d, p, "ETH");
    case "btc-vs-eth-etf-flow-battle":
      return buildBtcEth(d, p);
    case "etf-issuer-monthly-report":
      return buildIssuerMonthly(d, p);
    case "stablecoin-net-transfers-by-chain":
      return buildDuneStablecoin(d, p);
    case "digital-asset-treasuries":
      return configSnapshot(
        d,
        p,
        "Digital asset treasury data is disabled until a licensed provider/schema is configured.",
        ["DIGITAL_ASSET_TREASURIES_SOURCE_URL"].filter((k) => !process.env[k]),
      );
    case "monthly-unlock-watch":
      return configSnapshot(
        d,
        p,
        "Monthly unlock data is disabled until a reliable unlock provider is configured.",
        ["TOKEN_UNLOCKS_SOURCE_URL"].filter((k) => !process.env[k]),
      );
    case "large-holders-board":
      return configSnapshot(
        d,
        p,
        "Large holders require configured explorer ingestion before activation.",
        largeHolderMissingConfig(),
      );
    case "whale-transfers":
      return configSnapshot(
        d,
        p,
        "Whale transfers require Whale Alert or explorer collector credentials before activation.",
        whaleTransferMissingConfig(),
      );
    case "binance-liquidation-pulse":
      return configSnapshot(
        d,
        p,
        "Binance Liquidation Pulse requires the external collector to persist Binance Futures liquidation snapshots; no page/API request opens a websocket.",
        ["ENABLE_BINANCE_LIQUIDATION_PULSE"].filter((k) => !process.env[k]),
      );
    default:
      return configSnapshot(d, p, "Dataset is not enabled.");
  }
}
export async function refreshDataset(slug: string, period?: string) {
  return buildChartSnapshot(slug, period);
}
export async function refreshAllDatasets() {
  const out = [];
  for (const d of datasetRegistry)
    out.push(await buildChartSnapshot(d.slug, d.defaultPeriod));
  return out;
}
export { supply_pressure_score, long_short_imbalance };
