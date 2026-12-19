import {
  formatSignedSupplyPercent,
  formatSupplyCompact,
  rankedAt,
  stablecoinRankChange,
  type StablecoinHistory,
} from "./stablecoinSupply";

function latestSnapshotDay(history: StablecoinHistory, year: string) {
  const days = Object.keys(history.totals)
    .filter((day) => day.startsWith(year) || day === `${Number(year) + 1}-01-01`)
    .sort();
  const inYear = days.filter((day) => day.startsWith(year));
  return inYear.at(-1) || null;
}

export function stablecoinYearRange(history: StablecoinHistory, now: Date = new Date()) {
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const year = yesterday.slice(0, 4);
  const close = latestSnapshotDay(history, year);
  const previousClose = `${year}-01-01`;
  return { year, start: `${year}-01-01`, end: close || yesterday, close: close || yesterday, previousClose };
}

export function assessStablecoinYear(history: StablecoinHistory, now: Date = new Date()) {
  const range = stablecoinYearRange(history, now);
  const problems: string[] = [];
  if (history.failed.length) {
    problems.push(`${history.failed.length} chain charts failed`);
  }
  if (!range.close || history.totals[range.close] == null) problems.push(`no total snapshot on ${range.close}`);
  if (history.totals[range.previousClose] == null) problems.push(`no total snapshot on ${range.previousClose}`);
  const ranked = range.close ? rankedAt(history.chains, range.close) : [];
  if (ranked.length < 10) problems.push(`${ranked.length} chains have supply on ${range.close}`);
  const complete = problems.length === 0;
  return {
    ...range,
    complete,
    problems,
    chainCount: ranked.length,
    message: complete
      ? `Stablecoin supply ${range.year} is complete.`
      : `Stablecoin supply ${range.year} is not complete: ${problems.join("; ")}.`,
  };
}

export function rankStablecoinYear(history: StablecoinHistory, now: Date = new Date()) {
  const assessment = assessStablecoinYear(history, now);
  if (!assessment.complete) throw new Error(assessment.message);
  const priorRanked = rankedAt(history.chains, assessment.previousClose);
  const priorTop = priorRanked.slice(0, 10).map((row) => row.chain.slug);
  const current = rankedAt(history.chains, assessment.close).slice(0, 10);
  const total = history.totals[assessment.close];
  const previousTotal = history.totals[assessment.previousClose];
  const rows = current.map((row, index) => {
    const previous = row.chain.points[assessment.previousClose] || 0;
    const change = row.value - previous;
    const formattedPercent = previous > 0 ? formatSignedSupplyPercent(change, previous) : "—";
    return {
      rank: index + 1,
      slug: row.chain.slug,
      name: row.chain.name,
      rawName: row.chain.rawName,
      logoKey: row.chain.logoKey,
      logo: `https://icons.llamao.fi/icons/chains/rsz_${encodeURIComponent(row.chain.logoKey)}?w=96`,
      value: row.value,
      previous,
      change,
      formattedValue: formatSupplyCompact(row.value),
      formattedPercent,
      percentValue: previous > 0 ? change / previous : null,
      rankChange: previous > 0 || priorTop.includes(row.chain.slug)
        ? stablecoinRankChange(row.chain.slug, index + 1, priorTop)
        : { kind: "new" as const },
    };
  });
  const gainers = rows.filter((row) => row.change > 0);
  const highlight = gainers.length
    ? gainers.reduce((best, row) => (row.change > best.change ? row : best))
    : rows.reduce((worst, row) => (row.change < worst.change ? row : worst));
  return {
    assessment,
    total,
    previousTotal,
    totalChange: total - previousTotal,
    chainCount: assessment.chainCount,
    rows,
    highlight: {
      kind: highlight.change > 0 ? ("gain" as const) : ("loss" as const),
      slug: highlight.slug,
      name: highlight.name,
      logo: highlight.logo,
      change: highlight.change,
      formattedChange: formatSupplyCompact(highlight.change),
    },
  };
}
