import {
  assessChainRevenueDay,
  chainDisplayName,
  chainRevenueBarPercent,
  chainRevenueRankChange,
  formatChainRevenueAmount,
  formatChainRevenueShare,
  latestCompletedUtcDay,
  sumChainRevenue,
  topChainSlugs,
  utcDaysInclusive,
  type RevenueChain,
  type RevenueDays,
} from "./chainRevenueDaily";

export const CHAIN_REVENUE_YEAR_KEEP_DAYS = 800;

export function chainRevenueYearRange(now: Date = new Date()) {
  const latest = latestCompletedUtcDay(now);
  const year = latest.slice(0, 4);
  return { year, start: `${year}-01-01`, end: latest };
}

export function previousChainRevenueYear(start: string) {
  const year = Number(start.slice(0, 4)) - 1;
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

export function assessChainRevenueYear(days: RevenueDays, start: string, end: string, now: Date = new Date()) {
  const dates = utcDaysInclusive(start, end);
  const missing = dates.filter((date) => !days[date] || Object.keys(days[date]).length === 0);
  const latest = assessChainRevenueDay(days, end, now);
  const problems: string[] = [];
  if (!dates.length) problems.push(`${start} through ${end} is not a day range`);
  if (missing.length) problems.push(`missing chain revenue on ${missing.slice(0, 5).join(", ")}`);
  if (!latest.complete) problems.push(latest.message);
  const complete = problems.length === 0;
  return {
    start,
    end,
    complete,
    dates,
    incompleteDates: missing,
    problems,
    message: complete
      ? `Chain revenue ${start} through ${end} is complete.`
      : `Chain revenue ${start} through ${end} is not complete: ${problems.join(" | ")}.`,
  };
}

export function rankChainRevenueYear(
  days: RevenueDays,
  start: string,
  end: string,
  chains: RevenueChain[],
  priorTop: string[] = [],
) {
  const totals = sumChainRevenue(days, start, end);
  const named = new Map(chains.map((chain) => [chain.slug, chain]));
  const ranked = Object.entries(totals)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = ranked.reduce((sum, [, value]) => sum + value, 0);
  const max = ranked[0]?.[1] || 0;
  const rows = ranked.slice(0, 10).map(([slug, value], index) => {
    const chain = named.get(slug);
    return {
      rank: index + 1,
      slug,
      name: chainDisplayName(slug, chain?.name || slug),
      logo: "",
      value,
      formattedValue: formatChainRevenueAmount(value),
      barPercent: chainRevenueBarPercent(value, max),
      share: total > 0 ? value / total : 0,
      rankChange: chainRevenueRankChange(slug, index + 1, priorTop),
    };
  });
  return {
    total,
    chainCount: ranked.length,
    rows,
    formattedTotal: formatChainRevenueAmount(total),
    formattedLeaderShare: rows[0] ? formatChainRevenueShare(rows[0].share) : "—",
  };
}

export function priorYearTopSlugs(days: RevenueDays, start: string) {
  const prior = previousChainRevenueYear(start);
  return topChainSlugs(sumChainRevenue(days, prior.start, prior.end));
}
