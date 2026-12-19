import {
  cumulativeThrough,
  dayFill,
  isNyseHoliday,
  topIssuers,
  totalOn,
  type EtfFlowInput,
  type WeeklyIssuerModel,
} from "./btcEthEtfWeek";

export type YearQuarterModel = {
  date: string;
  label: string;
  value: number;
};

export type YearlyPanelModel = {
  asset: "BTC" | "ETH";
  year: string;
  periodLabel: string;
  metricLabel: "NET INFLOW" | "NET OUTFLOW";
  netFlow: number;
  priorYear: number | null;
  priorYearLabel: string;
  cumulative: number;
  quarters: YearQuarterModel[];
  issuers: WeeklyIssuerModel[];
  tradingDays: string[];
};

function iso(year: number, monthIndex: number, day: number) {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}

function yearTradingDays(year: number, through: string) {
  const days: string[] = [];
  for (let month = 0; month < 12; month += 1) {
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let day = 1; day <= last; day += 1) {
      const date = iso(year, month, day);
      if (date > through) return days;
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (dow === 0 || dow === 6 || isNyseHoliday(date)) continue;
      days.push(date);
    }
  }
  return days;
}

function latestFilledDay(btc: EtfFlowInput[], eth: EtfFlowInput[], year: number) {
  const through = `${year}-12-31`;
  const days = yearTradingDays(year, through);
  let latest: string | null = null;
  for (const date of days) {
    if (dayFill(btc, date) === "complete" && dayFill(eth, date) === "complete") latest = date;
    else if (latest) break;
  }
  return latest;
}

export function etfYearlyDecision(btcRows: EtfFlowInput[], ethRows: EtfFlowInput[], now: Date = new Date()) {
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const year = Number(yesterday.slice(0, 4));
  const btc = btcRows.filter((row) => !row.asset || row.asset === "BTC");
  const eth = ethRows.filter((row) => !row.asset || row.asset === "ETH");
  const latest = latestFilledDay(btc, eth, year);
  const problems: string[] = [];
  if (!latest) problems.push(`no complete BTC+ETH ETF session in ${year}`);
  const expected = latest ? yearTradingDays(year, latest) : [];
  const missing = expected.filter((date) => dayFill(btc, date) !== "complete" || dayFill(eth, date) !== "complete");
  if (missing.length) problems.push(`incomplete sessions: ${missing.slice(0, 5).join(", ")}`);
  const complete = problems.length === 0 && Boolean(latest);
  return {
    year: String(year),
    start: `${year}-01-01`,
    end: latest,
    complete,
    tradingDays: expected,
    problems,
    message: complete
      ? `ETF year ${year} is complete through ${latest}.`
      : `ETF year ${year} is not complete: ${problems.join("; ")}.`,
  };
}

function quarterOf(date: string) {
  const month = Number(date.slice(5, 7));
  return Math.floor((month - 1) / 3) + 1;
}

function priorYearNet(rows: EtfFlowInput[], year: number) {
  const days = yearTradingDays(year - 1, `${year - 1}-12-31`);
  if (!days.length) return null;
  let sum = 0;
  for (const date of days) {
    if (dayFill(rows, date) !== "complete") return null;
    sum += totalOn(rows, date) || 0;
  }
  return sum;
}

function panelFor(asset: "BTC" | "ETH", rows: EtfFlowInput[], decision: ReturnType<typeof etfYearlyDecision>): YearlyPanelModel {
  const year = Number(decision.year);
  const quarters = [1, 2, 3, 4].map((quarter) => {
    const dates = decision.tradingDays.filter((date) => quarterOf(date) === quarter);
    const value = dates.reduce((sum, date) => sum + (totalOn(rows, date) || 0), 0);
    return { date: `${decision.year}-Q${quarter}`, label: `Q${quarter} ${decision.year}`, value };
  });
  const netFlow = decision.tradingDays.reduce((sum, date) => sum + (totalOn(rows, date) || 0), 0);
  const last = decision.tradingDays[decision.tradingDays.length - 1];
  return {
    asset,
    year: decision.year,
    periodLabel: `${decision.year} FULL YEAR`,
    metricLabel: netFlow >= 0 ? "NET INFLOW" : "NET OUTFLOW",
    netFlow,
    priorYear: priorYearNet(rows, year),
    priorYearLabel: `PRIOR YEAR · ${year - 1}`,
    cumulative: last ? cumulativeThrough(rows, last) : 0,
    quarters,
    issuers: topIssuers(rows, decision.tradingDays),
    tradingDays: decision.tradingDays,
  };
}

export function buildYearlyPanels(btcRows: EtfFlowInput[], ethRows: EtfFlowInput[], now: Date = new Date()) {
  const decision = etfYearlyDecision(btcRows, ethRows, now);
  if (!decision.complete) return { decision, panels: null as YearlyPanelModel[] | null };
  const btc = btcRows.filter((row) => !row.asset || row.asset === "BTC");
  const eth = ethRows.filter((row) => !row.asset || row.asset === "ETH");
  return { decision, panels: [panelFor("BTC", btc, decision), panelFor("ETH", eth, decision)] };
}
