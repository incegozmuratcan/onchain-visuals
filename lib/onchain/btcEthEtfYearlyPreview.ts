import { datasetRegistry } from "./registry";
import type { ChartSnapshot } from "./types";

/** Local visual fixture matching the approved 2026 yearly ETF card. Not publishable. */
export function buildBtcEthEtfYearlyPreview(): ChartSnapshot {
  const d = datasetRegistry.find((entry) => entry.slug === "btc-eth-etf-yearly-flowboard")!;
  const panel = (
    asset: "BTC" | "ETH",
    net: number,
    formattedNet: string,
    prior: number,
    formattedPrior: string,
    cumulative: number,
    formattedCumulative: string,
    quarters: [number, string][],
    issuers: { ticker: string; name: string; value: number; formattedValue: string }[],
  ) => ({
    asset,
    periodLabel: "2026 FULL YEAR",
    metricLabel: net >= 0 ? "NET INFLOW" : "NET OUTFLOW",
    netFlow: net,
    formattedNet,
    priorYear: { label: "PRIOR YEAR · 2025", value: prior, formattedValue: formattedPrior },
    cumulative,
    formattedCumulative,
    quarters: quarters.map(([value, formattedValue], index) => ({
      date: `2026-Q${index + 1}`,
      label: `Q${index + 1} 2026`,
      value,
      formattedValue,
    })),
    issuers,
  });
  return {
    datasetId: d.id,
    datasetSlug: d.slug,
    title: "ETF Yearly Flowboard",
    subtitle: "Full-year capital movement across US spot Bitcoin and Ethereum ETFs.",
    date: "2026-12-19",
    period: "yearly",
    category: d.category,
    status: "active",
    freshness: {
      status: "fresh",
      lastUpdatedAt: "2026-12-19T18:20:00.000Z",
      source: "Farside",
      fallbackUsed: false,
      missingConfig: [],
      message: null,
    },
    headlineMetrics: [],
    series: {
      bars: [],
      lines: [],
      areas: [],
      cards: [
        panel("BTC", -7.46e9, "-$7.46B", 21.35e9, "+$21.35B", 49.14e9, "+$49.14B", [
          [-496e6, "-$496M"],
          [-4.89e9, "-$4.89B"],
          [6.36e9, "+$6.36B"],
          [-8.43e9, "-$8.43B"],
        ], [
          { ticker: "GBTC", name: "Grayscale", value: -3.25e9, formattedValue: "-$3.25B" },
          { ticker: "IBIT", name: "BlackRock", value: -2.54e9, formattedValue: "-$2.54B" },
          { ticker: "FBTC", name: "Fidelity", value: -2.21e9, formattedValue: "-$2.21B" },
        ]),
        panel("ETH", -1.73e9, "-$1.73B", 9.69e9, "+$9.69B", 10.62e9, "+$10.62B", [
          [-758e6, "-$758M"],
          [-715e6, "-$715M"],
          [3.05e9, "+$3.05B"],
          [-3.30e9, "-$3.30B"],
        ], [
          { ticker: "ETHA", name: "BlackRock", value: -1.77e9, formattedValue: "-$1.77B" },
          { ticker: "ETHB", name: "BlackRock Staked", value: 619e6, formattedValue: "+$619M" },
          { ticker: "ETHE", name: "Grayscale", value: -488e6, formattedValue: "-$488M" },
        ]),
      ],
      tables: [],
      calendar: [],
    },
    insights: [],
    sourceLabel: "Farside",
    sourceUrl: null,
    exportFormats: ["1600x900"],
    warnings: ["Preview fixture. Not for publishing."],
    metadata: {
      layout: "btc-eth-yearly-split",
      view: "yearly",
      year: "2026",
      periodStart: "2026-01-01",
      periodEnd: "2026-12-18",
      previewState: "yearly-demo",
      defaultExportFormat: "1536x1134",
    },
  };
}
