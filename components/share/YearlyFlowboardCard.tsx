import type { Ref } from "react";
import type { ChartSnapshot } from "@/lib/onchain/types";
import { dayBarPercent, issuerBarPercent } from "@/lib/onchain/btcEthEtfWeek";
import { BitcoinMedallion, EthereumMedallion } from "./AssetMedallions";
import { ShareCardFrame, type ShareCardBrand } from "./ShareCardFrame";

type QuarterRow = { date: string; label: string; value: number; formattedValue: string };
type IssuerRow = { ticker: string; name: string; value: number; formattedValue: string };
type YearPanel = {
  asset: "BTC" | "ETH";
  periodLabel: string;
  metricLabel: string;
  netFlow: number;
  formattedNet: string;
  priorYear?: { label?: string; value: number; formattedValue: string } | null;
  cumulative: number;
  formattedCumulative: string;
  quarters: QuarterRow[];
  issuers: IssuerRow[];
};

function displayFlow(value?: string | null) {
  if (!value) return "—";
  return value.replace(/-/g, "−");
}

function amountColor(value: number) {
  return value < 0 ? "#b0153f" : "#127a45";
}

function YearIssuerRow({
  ticker,
  name,
  value,
  formattedValue,
  maxAbs,
}: IssuerRow & { maxAbs: number }) {
  const width = issuerBarPercent(value, maxAbs);
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <div className="grid min-w-0 flex-1 grid-cols-[4.25rem_minmax(0,1fr)] items-baseline lg:grid-cols-[5.125rem_minmax(0,1fr)]">
          <span data-issuer-ticker={ticker} className="whitespace-nowrap text-[16px] font-black tracking-[-0.03em] text-[#111] lg:text-[20px]">
            {ticker}
          </span>
          <span data-issuer-name={name} className="min-w-0 truncate text-[14px] font-medium text-[#7b808a] lg:text-[18px]">
            {name}
          </span>
        </div>
        <span
          data-issuer-flow={formattedValue}
          className="shrink-0 whitespace-nowrap text-right text-[16px] font-black tabular-nums tracking-[-0.03em] lg:text-[22px]"
          style={{ color: value < 0 ? "#b0153f" : "#127a45" }}
        >
          {displayFlow(formattedValue)}
        </span>
      </div>
      <div className="mt-[7px] h-[3px] rounded-[3px] bg-[#e8eaee]" data-issuer-bar="proportional">
        <span
          className="block h-[3px] rounded-[3px]"
          style={{
            width: `${width}%`,
            backgroundColor: value < 0 ? "#c8203f" : "#127a45",
          }}
        />
      </div>
    </>
  );
}

function FlowPanel({ panel }: { panel: YearPanel }) {
  const net = Number(panel.netFlow) || 0;
  const cumulative = Number(panel.cumulative) || 0;
  const priorValue = panel.priorYear == null ? null : Number(panel.priorYear.value);
  const prior = priorValue != null && Number.isFinite(priorValue) ? priorValue : null;
  const quarters = panel.quarters || [];
  const issuers = [...(panel.issuers || [])].sort((a, b) => Math.abs(Number(b.value) || 0) - Math.abs(Number(a.value) || 0));
  const quarterMax = Math.max(1, ...quarters.map((row) => Math.abs(Number(row.value) || 0)));
  const issuerMax = Math.max(1, ...issuers.map((row) => Math.abs(Number(row.value) || 0)));

  return (
    <section
      aria-label={`${panel.asset} ETF flows`}
      data-asset={panel.asset}
      className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[22px] border-[1.5px] border-[#cfd4dc] bg-[#f5f6f8] px-4 pb-5 pt-6 lg:px-8 lg:pb-[30px] lg:pt-9"
    >
      <div className="text-[20px] font-extrabold leading-[1.1] text-[#111] lg:text-[27px]">{panel.periodLabel}</div>
      <div className="mt-1 text-[11px] font-bold uppercase tracking-[2px] text-[#9aa0a8] lg:text-[14px] lg:tracking-[3px]">
        {panel.metricLabel}
      </div>
      <div
        data-hero-flow={panel.formattedNet}
        className="mt-[10px] w-fit whitespace-nowrap text-[40px] font-black leading-[1.1] tracking-[-1.5px] tabular-nums lg:text-[64px]"
        style={{ color: amountColor(net) }}
      >
        {displayFlow(panel.formattedNet)}
      </div>
      <div className="absolute right-4 top-5 lg:right-8 lg:top-[30px]">
        {panel.asset === "ETH" ? (
          <EthereumMedallion className="block h-14 w-14 lg:h-[84px] lg:w-[84px]" />
        ) : (
          <BitcoinMedallion className="block h-14 w-14 lg:h-[84px] lg:w-[84px]" />
        )}
      </div>
      <div className="mt-5 flex gap-3 lg:mt-[26px] lg:gap-4">
        <div data-chip="prior-week" className="min-w-0 flex-1 rounded-[14px] bg-[#e8eaee] px-3 py-3 lg:px-[22px] lg:py-4">
          <div className="truncate text-[11px] font-extrabold uppercase tracking-[1px] text-[#6b7079] lg:text-[15px] lg:tracking-[2px]">
            {panel.priorYear?.label || "PRIOR YEAR"}
          </div>
          <div
            className="mt-1.5 whitespace-nowrap text-[18px] font-black tracking-[-0.03em] tabular-nums lg:text-[28px]"
            style={{ color: prior == null ? "#6b7079" : amountColor(prior) }}
          >
            {displayFlow(panel.priorYear?.formattedValue)}
          </div>
        </div>
        <div data-chip="cumulative" className="min-w-0 flex-1 rounded-[14px] bg-[#e8eaee] px-3 py-3 lg:px-[22px] lg:py-4">
          <div className="truncate text-[11px] font-extrabold uppercase tracking-[1px] text-[#6b7079] lg:text-[15px] lg:tracking-[2px]">
            Cumulative
          </div>
          <div
            className="mt-1.5 whitespace-nowrap text-[18px] font-black tracking-[-0.03em] tabular-nums lg:text-[28px]"
            style={{ color: amountColor(cumulative) }}
          >
            {displayFlow(panel.formattedCumulative)}
          </div>
        </div>
      </div>
      <ul className="mt-5 flex flex-col gap-2 lg:mt-[26px]">
        {quarters.map((quarter) => {
          const value = Number(quarter.value) || 0;
          const width = dayBarPercent(value, quarterMax);
          return (
            <li
              key={`${panel.asset}-${quarter.label}`}
              className="grid h-[54px] grid-cols-[112px_minmax(0,1fr)_118px] items-center gap-x-2 rounded-[14px] bg-[#e8eaee] px-5"
            >
              <div className="whitespace-nowrap text-[21px] font-black tracking-[-0.02em] text-[#111]">{quarter.label}</div>
              <div className="relative h-9">
                <div className="absolute bottom-0 left-1/2 top-0 z-[2] w-[2px] -translate-x-1/2 rounded-[1px] bg-[#020617]" />
                {value !== 0 ? (
                  <div
                    data-day-bar={quarter.label}
                    className="absolute top-1/2 z-[1] -mt-1.5 h-3 min-w-[12px] rounded-[6px]"
                    style={{
                      width: `min(${width}%, calc(50% - 12px))`,
                      backgroundColor: value < 0 ? "#b0153f" : "#127a45",
                      ...(value < 0 ? { right: "50%" } : { left: "50%" }),
                    }}
                  />
                ) : null}
              </div>
              <div
                data-day-flow={quarter.formattedValue}
                className="whitespace-nowrap text-right text-[22px] font-black tabular-nums tracking-[-0.03em]"
                style={{ color: amountColor(value) }}
              >
                {displayFlow(quarter.formattedValue)}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-[18px] border-t border-[#eef0f3] pt-1.5">
        <ul>
          {issuers.map((row) => (
            <li key={`${panel.asset}-${row.ticker}`} className="pt-2">
              <YearIssuerRow {...row} maxAbs={issuerMax} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function YearlyFlowboardCard({
  data,
  brand,
  cardRef,
}: {
  data: ChartSnapshot;
  brand?: ShareCardBrand;
  cardRef?: Ref<HTMLDivElement>;
}) {
  const panels = ((data.series?.cards || []) as YearPanel[]).filter((panel) => panel?.asset === "BTC" || panel?.asset === "ETH");
  const ordered = ["BTC", "ETH"]
    .map((asset) => panels.find((panel) => panel.asset === asset))
    .filter((panel): panel is YearPanel => Boolean(panel));
  return (
    <ShareCardFrame
      cardRef={cardRef}
      brand={brand}
      density="weekly"
      eyebrow="Capital Flows · BTC + ETH ETF"
      region="US"
      title={data.title || "ETF Yearly Flowboard"}
      description={data.subtitle || "Full-year capital movement across US spot Bitcoin and Ethereum ETFs."}
      source="Farside"
      updatedAt={data.freshness?.lastUpdatedAt}
    >
      <div data-testid="weekly-flowboard" data-timeline="year" className="grid h-full min-h-0 flex-1 grid-cols-1 gap-7 md:grid-cols-2">
        {ordered.map((panel) => (
          <FlowPanel key={panel.asset} panel={panel} />
        ))}
      </div>
    </ShareCardFrame>
  );
}
