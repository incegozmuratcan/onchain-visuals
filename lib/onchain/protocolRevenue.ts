/**
 * Protocol Revenue share cards: DefiLlama dailyRevenue, parent-aggregated.
 *
 * Stablecoin issuers stay off the Top 10. Tether and Circle are shown on the
 * unranked reserve-yield strip. Child protocols roll up to their DefiLlama
 * parent (Hyperliquid Perps + Spot → Hyperliquid). Chains are excluded.
 * This file has no imports so the share scripts can transpile it on its own.
 */

export const PROTOCOL_REVENUE_OVERVIEW_URL =
  "https://api.llama.fi/overview/fees?excludeTotalDataChart=false&excludeTotalDataChartBreakdown=false&dataType=dailyRevenue";
export const PROTOCOL_REVENUE_PARENTS_URL = "https://api.llama.fi/lite/protocols2";

export const PROTOCOL_TOP_COUNT = 10;
export const PROTOCOL_LOGO_SCAN_COUNT = 15;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const PANEL_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const DISPLAY_ALIASES: Record<string, string> = {
  "world liberty financial": "World Liberty",
  "hyperliquid l1": "Hyperliquid",
  hyperliquid: "Hyperliquid",
  pump: "Pumpfun",
  Pumpfun: "",
  "pump.fun": "pump.fun",
  aero: "Aerodrome",
  aerodrome: "Aerodrome",
  "aero-protocol": "Aerodrome",
  maker: "Sky",
  sky: "Sky",
};

export type ProtocolRevenueKind = "weekly" | "monthly" | "yearly";

export type ProtocolRevenueRankChange = {
  kind: "up" | "down" | "new";
  places?: number;
};

export type ProtocolRevenueEntity = {
  slug: string;
  name: string;
  logo: string;
  category: string;
  issuer: boolean;
};

export type ProtocolRevenueDays = Record<string, Record<string, number>>;

export type ProtocolRevenueHistory = {
  entities: ProtocolRevenueEntity[];
  days: ProtocolRevenueDays;
  fetchedAt: string;
  url: string;
};

export type ProtocolRevenueRow = {
  rank: number;
  slug: string;
  name: string;
  logo: string;
  value: number;
  formattedValue: string;
  barPercent: number;
  share: number;
  rankChange?: ProtocolRevenueRankChange | null;
};

export type FetchJson = (url: string, options?: { timeoutMs?: number; retries?: number }) => Promise<any>;

export function utcDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addUtcDays(day: string, delta: number) {
  return utcDay(new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS));
}

export function latestCompletedUtcDay(now: Date = new Date()) {
  return addUtcDays(utcDay(now), -1);
}

export function utcDaysInclusive(start: string, end: string) {
  if (!DATE_RE.test(start) || !DATE_RE.test(end) || start > end) return [];
  const dates: string[] = [];
  for (let day = start; day <= end; day = addUtcDays(day, 1)) dates.push(day);
  return dates;
}

export function lastCompletedUtcWeek(now: Date = new Date()) {
  const yesterday = latestCompletedUtcDay(now);
  const sundayOffset = new Date(`${yesterday}T00:00:00Z`).getUTCDay();
  const end = addUtcDays(yesterday, -sundayOffset);
  return { start: addUtcDays(end, -6), end };
}

export function lastCompletedUtcMonth(now: Date = new Date()) {
  const [year, month] = utcDay(now).split("-").map(Number);
  const startDate = new Date(Date.UTC(year, month - 2, 1));
  const endDate = new Date(Date.UTC(year, month - 1, 0));
  return { start: utcDay(startDate), end: utcDay(endDate) };
}

export function previousUtcWeek(start: string) {
  return { start: addUtcDays(start, -7), end: addUtcDays(start, -1) };
}

export function previousUtcMonth(start: string) {
  const [year, month] = start.split("-").map(Number);
  const startDate = new Date(Date.UTC(year, month - 2, 1));
  const endDate = new Date(Date.UTC(year, month - 1, 0));
  return { start: utcDay(startDate), end: utcDay(endDate) };
}

/**
 * Yearly card period. After January 1 the closed year is the previous calendar
 * year. During the year the card is year-to-date through the latest completed
 * UTC day, which is the approved 2026 recast.
 */
export function protocolRevenueYearRange(now: Date = new Date()) {
  const latest = latestCompletedUtcDay(now);
  const year = Number(latest.slice(0, 4));
  return { year, start: `${year}-01-01`, end: latest };
}

export function previousUtcYear(start: string) {
  const year = Number(start.slice(0, 4)) - 1;
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

export function protocolRevenuePeriodRange(kind: ProtocolRevenueKind, now: Date = new Date()) {
  if (kind === "weekly") return lastCompletedUtcWeek(now);
  if (kind === "monthly") return lastCompletedUtcMonth(now);
  const year = protocolRevenueYearRange(now);
  return { start: year.start, end: year.end };
}

export function protocolRevenuePriorRange(kind: ProtocolRevenueKind, start: string) {
  if (kind === "weekly") return previousUtcWeek(start);
  if (kind === "monthly") return previousUtcMonth(start);
  return previousUtcYear(start);
}

export function protocolSlug(raw: string) {
  return String(raw || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "") || "protocol";
}

export function protocolDisplayName(raw: string, slug = "") {
  const key = String(raw || "").trim();
  const alias = DISPLAY_ALIASES[key.toLowerCase()] || DISPLAY_ALIASES[String(slug || "").toLowerCase()];
  const name = alias || key || slug || "Protocol";
  if (name === "Hyperliquid L1") return "Hyperliquid";
  return name;
}

export function formatProtocolRevenueAmount(value: number) {
  const v = Math.max(0, Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 999_950) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1000) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${Math.round(v)}`;
}

export function formatProtocolRevenueShare(share: number) {
  return `${(Math.max(0, Number(share) || 0) * 100).toFixed(1)}%`;
}

export function protocolRevenueBarPercent(value: number, max: number) {
  if (!(max > 0) || !(value > 0)) return 0;
  return Math.round(1000 * Math.sqrt(Math.min(1, value / max))) / 10;
}

export function protocolRevenueRankChange(
  slug: string,
  rank: number,
  priorTop: string[],
): ProtocolRevenueRankChange | null {
  const priorIndex = priorTop.indexOf(slug);
  if (priorIndex < 0) return { kind: "new" };
  const priorRank = priorIndex + 1;
  if (priorRank === rank) return null;
  if (rank < priorRank) return { kind: "up", places: priorRank - rank };
  return { kind: "down", places: rank - priorRank };
}

function parentSlug(parentId: string) {
  return String(parentId || "").replace(/^parent#/, "") || "protocol";
}

function isIssuer(category: string, name: string, slug: string) {
  if (String(category || "") === "Stablecoin Issuer") return true;
  const key = `${name} ${slug}`.toLowerCase();
  return key.includes("tether") || /(^|[^a-z])circle([^a-z]|$)/.test(key);
}

function chartDay(ts: unknown) {
  const n = typeof ts === "number" ? ts : Number(ts);
  if (!Number.isFinite(n)) return null;
  const ms = n < 1e12 ? n * 1000 : n;
  if (ms % DAY_MS !== 0) return null;
  return utcDay(new Date(ms));
}

export function buildProtocolRevenueHistory(overview: any, lite: any): ProtocolRevenueHistory {
  const feeRows = Array.isArray(overview?.protocols) ? overview.protocols : [];
  const liteRows = Array.isArray(lite?.protocols) ? lite.protocols : [];
  const parents = Array.isArray(lite?.parentProtocols) ? lite.parentProtocols : [];
  const parentById = new Map<string, any>();
  for (const parent of parents) {
    if (parent?.id) parentById.set(String(parent.id), parent);
  }
  const liteByName = new Map<string, any>();
  for (const row of liteRows) {
    const name = String(row?.name || "").trim();
    if (name && !liteByName.has(name)) liteByName.set(name, row);
  }

  const entities = new Map<string, ProtocolRevenueEntity>();
  const nameToSlug = new Map<string, string>();

  for (const fee of feeRows) {
    const feeName = String(fee?.name || "").trim();
    if (!feeName) continue;
    if (String(fee?.protocolType || "") === "chain") continue;
    const liteRow = liteByName.get(feeName);
    const parentId = String(liteRow?.parentProtocol || "");
    const parent = parentId ? parentById.get(parentId) : null;
    const slug = parentId ? parentSlug(parentId) : protocolSlug(fee?.slug || feeName);
    const rawName = parent?.name || fee?.displayName || feeName;
    const category = String(parent?.category || fee?.category || liteRow?.category || "");
    const issuer = isIssuer(category, rawName, slug) || isIssuer(String(fee?.category || ""), feeName, String(fee?.slug || ""));
    const logo = String(parent?.logo || fee?.logo || liteRow?.logo || "").split("?")[0];
    if (!entities.has(slug)) {
      entities.set(slug, {
        slug,
        name: protocolDisplayName(rawName, slug),
        logo: logo || `https://icons.llamao.fi/icons/protocols/${encodeURIComponent(slug)}`,
        category,
        issuer,
      });
    } else if (issuer) {
      const current = entities.get(slug)!;
      current.issuer = true;
    }
    nameToSlug.set(feeName, slug);
  }

  const days: ProtocolRevenueDays = {};
  const breakdown = Array.isArray(overview?.totalDataChartBreakdown) ? overview.totalDataChartBreakdown : [];
  for (const point of breakdown) {
    const day = chartDay(Array.isArray(point) ? point[0] : point?.date);
    const row = Array.isArray(point) ? point[1] : point?.breakdown;
    if (!day || !row || typeof row !== "object") continue;
    const bucket = (days[day] ||= {});
    for (const [name, value] of Object.entries(row as Record<string, unknown>)) {
      const slug = nameToSlug.get(name);
      const amount = Number(value);
      if (!slug || !Number.isFinite(amount)) continue;
      bucket[slug] = (bucket[slug] || 0) + amount;
    }
  }

  return {
    entities: [...entities.values()],
    days,
    fetchedAt: new Date().toISOString(),
    url: PROTOCOL_REVENUE_OVERVIEW_URL,
  };
}

export async function fetchProtocolRevenueHistory(
  fetchJson: FetchJson,
  { now = new Date() }: { now?: Date } = {},
): Promise<ProtocolRevenueHistory> {
  const [overview, lite] = await Promise.all([
    fetchJson(PROTOCOL_REVENUE_OVERVIEW_URL, { timeoutMs: 90_000, retries: 2 }),
    fetchJson(PROTOCOL_REVENUE_PARENTS_URL, { timeoutMs: 60_000, retries: 2 }),
  ]);
  const history = buildProtocolRevenueHistory(overview, lite);
  if (history.entities.length < 50) {
    throw new Error(`DefiLlama protocol revenue listed ${history.entities.length} entities.`);
  }
  history.fetchedAt = now.toISOString();
  return history;
}

export function sumProtocolRevenue(days: ProtocolRevenueDays, start: string, end: string) {
  const totals: Record<string, number> = {};
  for (const date of utcDaysInclusive(start, end)) {
    for (const [slug, value] of Object.entries(days[date] || {})) {
      if (!Number.isFinite(value)) continue;
      totals[slug] = (totals[slug] || 0) + value;
    }
  }
  return totals;
}

function rankedProtocols(totals: Record<string, number>, entities: ProtocolRevenueEntity[]) {
  const bySlug = new Map(entities.map((entity) => [entity.slug, entity]));
  return Object.entries(totals)
    .filter(([slug, value]) => value > 0 && bySlug.get(slug) && !bySlug.get(slug)!.issuer)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function topProtocolSlugs(
  totals: Record<string, number>,
  entities: ProtocolRevenueEntity[],
  count = PROTOCOL_TOP_COUNT,
) {
  return rankedProtocols(totals, entities).slice(0, count).map(([slug]) => slug);
}

export function assessProtocolRevenuePeriod(history: ProtocolRevenueHistory, start: string, end: string) {
  const dates = utcDaysInclusive(start, end);
  const problems: string[] = [];
  if (!dates.length) problems.push(`${start} through ${end} is not a day range`);
  const missing = dates.filter((date) => !history.days[date] || Object.keys(history.days[date]).length < 20);
  if (missing.length) problems.push(`missing protocol revenue on ${missing.slice(0, 5).join(", ")}`);
  const complete = problems.length === 0;
  return {
    start,
    end,
    complete,
    dates,
    incompleteDates: missing,
    problems,
    message: complete
      ? `Protocol revenue ${start} through ${end} is complete.`
      : `Protocol revenue ${start} through ${end} is not complete: ${problems.join("; ")}.`,
  };
}

function issuerValue(totals: Record<string, number>, entities: ProtocolRevenueEntity[], slug: string, name: string) {
  const direct = totals[slug];
  if (Number.isFinite(direct) && direct > 0) return direct;
  const match = entities.find((entity) => entity.issuer && (entity.slug === slug || entity.name === name));
  return match ? Number(totals[match.slug]) || 0 : 0;
}

export function rankProtocolRevenuePeriod(
  history: ProtocolRevenueHistory,
  kind: ProtocolRevenueKind,
  now: Date = new Date(),
  count = PROTOCOL_TOP_COUNT,
) {
  const range = protocolRevenuePeriodRange(kind, now);
  const prior = protocolRevenuePriorRange(kind, range.start);
  const assessment = assessProtocolRevenuePeriod(history, range.start, range.end);
  if (!assessment.complete) throw new Error(assessment.message);
  const totals = sumProtocolRevenue(history.days, range.start, range.end);
  const priorTotals = sumProtocolRevenue(history.days, prior.start, prior.end);
  const priorTop = topProtocolSlugs(priorTotals, history.entities, count);
  const ranked = rankedProtocols(totals, history.entities);
  if (ranked.length < count) {
    throw new Error(`Protocol revenue ${range.start} through ${range.end} has ${ranked.length} protocols; the card needs ${count}.`);
  }
  const total = ranked.reduce((sum, [, value]) => sum + value, 0);
  const previousTotal = rankedProtocols(priorTotals, history.entities).reduce((sum, [, value]) => sum + value, 0);
  const bySlug = new Map(history.entities.map((entity) => [entity.slug, entity]));
  const max = ranked[0]?.[1] || 0;
  const rows: ProtocolRevenueRow[] = ranked.slice(0, count).map(([slug, value], index) => {
    const entity = bySlug.get(slug)!;
    return {
      rank: index + 1,
      slug,
      name: entity.name,
      logo: entity.logo,
      value,
      formattedValue: formatProtocolRevenueAmount(value),
      barPercent: protocolRevenueBarPercent(value, max),
      share: total > 0 ? value / total : 0,
      rankChange: protocolRevenueRankChange(slug, index + 1, priorTop),
    };
  });
  const tether = issuerValue(totals, history.entities, "tether", "Tether");
  const circle = issuerValue(totals, history.entities, "circle-usdc", "Circle")
    || issuerValue(totals, history.entities, "circle", "Circle");
  const tetherEntity = history.entities.find((entity) => entity.slug === "tether")
    || history.entities.find((entity) => entity.name === "Tether");
  const circleEntity = history.entities.find((entity) => entity.slug === "circle-usdc" || entity.slug === "circle")
    || history.entities.find((entity) => entity.name === "Circle" || entity.name === "Circle USDC");
  return {
    assessment,
    range,
    prior,
    total,
    previousTotal,
    protocolCount: ranked.length,
    rows,
    leader: rows[0],
    priorLeader: priorTop[0] || null,
    issuers: {
      tether: {
        slug: "tether",
        name: "Tether",
        logo: tetherEntity?.logo || "https://icons.llamao.fi/icons/protocols/tether",
        value: tether,
        formattedValue: formatProtocolRevenueAmount(tether),
      },
      circle: {
        slug: "circle",
        name: "Circle",
        logo: circleEntity?.logo || "https://icons.llamao.fi/icons/protocols/circle-usdc",
        value: circle,
        formattedValue: formatProtocolRevenueAmount(circle),
      },
    },
    scan: ranked.slice(0, PROTOCOL_LOGO_SCAN_COUNT).map(([slug]) => bySlug.get(slug)!).filter(Boolean),
  };
}

function parts(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return { year, month: month - 1, date };
}

export function protocolRevenueCopy(kind: ProtocolRevenueKind, start: string, end: string) {
  if (kind === "weekly") {
    const first = parts(start);
    const last = parts(end);
    const sameMonth = first.year === last.year && first.month === last.month;
    const subtitleRange = sameMonth
      ? `${SHORT_MONTHS[first.month]} ${first.date}–${last.date}, ${first.year}`
      : `${SHORT_MONTHS[first.month]} ${first.date}–${SHORT_MONTHS[last.month]} ${last.date}, ${first.year}`;
    const panelDay = sameMonth
      ? `${PANEL_MONTHS[first.month]} ${first.date}–${last.date}`
      : `${PANEL_MONTHS[first.month]} ${first.date}–${PANEL_MONTHS[last.month]} ${last.date}`;
    return {
      subtitle: `Revenue kept by protocols, stablecoin issuers shown separately, ${subtitleRange}.`,
      panelDay,
      panelYear: String(first.year),
      titleBadge: "7D",
      captionRange: sameMonth
        ? `${FULL_MONTHS[first.month]} ${first.date}–${last.date}`
        : `${FULL_MONTHS[first.month]} ${first.date} – ${FULL_MONTHS[last.month]} ${last.date}`,
    };
  }
  if (kind === "monthly") {
    const parsed = parts(start);
    return {
      subtitle: `Revenue kept by protocols, stablecoin issuers shown separately, ${FULL_MONTHS[parsed.month]} ${parsed.year}.`,
      panelDay: PANEL_MONTHS[parsed.month],
      panelYear: String(parsed.year),
      titleBadge: "1M",
      captionRange: `${FULL_MONTHS[parsed.month]} ${parsed.year}`,
    };
  }
  const year = start.slice(0, 4);
  return {
    subtitle: `Revenue kept by protocols, stablecoin issuers shown separately, ${year}.`,
    panelDay: year,
    panelYear: "FULL YEAR",
    titleBadge: "1Y",
    captionRange: year,
  };
}
