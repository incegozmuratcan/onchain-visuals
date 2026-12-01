type CaptionSnapshot = {
  datasetSlug?: string;
  metadata?: { latestCompletedDate?: string | null; layout?: string };
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const PANEL_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** X counts supplementary-plane emoji as two characters. */
export function xWeightedLength(text: string) {
  let length = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    length += code > 0xffff ? 2 : 1;
  }
  return length;
}

function parts(day: string) {
  if (!DATE_RE.test(day)) throw new Error(`Chain Revenue caption requires a YYYY-MM-DD day, got ${day || "none"}.`);
  const [year, month, date] = day.split("-").map(Number);
  return { year, month: month - 1, date };
}

/** "November 21". Full month name, no year. The card already shows the year. */
export function formatChainRevenueFullDay(day: string) {
  const parsed = parts(day);
  return `${FULL_MONTHS[parsed.month]} ${parsed.date}`;
}

/**
 * Plain question in simple English so X's translate button reads cleanly in any
 * language. The date is the UTC day drawn on the card. The card carries the
 * numbers. No hashtags, cashtags, or emoji.
 */
export function buildChainRevenueDailyCaption(snapshot: CaptionSnapshot) {
  return `How much revenue did blockchains generate on ${formatChainRevenueFullDay(String(snapshot?.metadata?.latestCompletedDate || ""))}?`;
}

export type ChainRevenuePeriodCopy = {
  subtitle: string;
  panelDay: string;
  panelYear: string;
  caption: string;
};

/** Card copy and caption for a Monday–Sunday week. */
export function chainRevenueWeekCopy(start: string, end: string): ChainRevenuePeriodCopy {
  const first = parts(start);
  const last = parts(end);
  if (start > end) throw new Error(`Chain Revenue week ${start} starts after ${end}.`);
  const sameMonth = first.year === last.year && first.month === last.month;
  const sameYear = first.year === last.year;
  const subtitleRange = sameMonth
    ? `${SHORT_MONTHS[first.month]} ${first.date}–${last.date}, ${first.year}`
    : sameYear
      ? `${SHORT_MONTHS[first.month]} ${first.date}–${SHORT_MONTHS[last.month]} ${last.date}, ${first.year}`
      : `${SHORT_MONTHS[first.month]} ${first.date}, ${first.year}–${SHORT_MONTHS[last.month]} ${last.date}, ${last.year}`;
  const panelDay = sameMonth
    ? `${PANEL_MONTHS[first.month]} ${first.date}–${last.date}`
    : `${PANEL_MONTHS[first.month]} ${first.date}–${PANEL_MONTHS[last.month]} ${last.date}`;
  const captionRange = sameYear
    ? `${FULL_MONTHS[first.month]} ${first.date} – ${FULL_MONTHS[last.month]} ${last.date}`
    : `${FULL_MONTHS[first.month]} ${first.date}, ${first.year} – ${FULL_MONTHS[last.month]} ${last.date}, ${last.year}`;
  return {
    subtitle: `Revenue captured by the blockchains themselves, ${subtitleRange}.`,
    panelDay,
    panelYear: sameYear ? String(first.year) : `${first.year}–${last.year}`,
    caption: `How much revenue did blockchains generate last week? (${captionRange})`,
  };
}

/**
 * Card labels for one calendar month. `start` is the first UTC day.
 * `caption` is not the X post. Posts use buildChainRevenueMonthlyCaption.
 */
export function chainRevenueMonthCopy(start: string): ChainRevenuePeriodCopy {
  const parsed = parts(start);
  const full = `${FULL_MONTHS[parsed.month]} ${parsed.year}`;
  return {
    subtitle: `Revenue captured by the blockchains themselves, ${full}.`,
    panelDay: PANEL_MONTHS[parsed.month],
    panelYear: String(parsed.year),
    caption: `How much revenue did blockchains generate over the full month of ${full}?`,
  };
}

export function buildChainRevenueWeeklyCaption(start: string, end: string) {
  return chainRevenueWeekCopy(start, end).caption;
}

export type ChainRevenueMonthlyCaptionRow = {
  rank: number;
  name: string;
  /** Null when the rank did not change. The #1 chain is never phrased as a riser. */
  rankChange?: { kind: "up" | "down" | "new"; places?: number } | null;
};

export type ChainRevenueMonthlyCaptionInput = {
  /** First UTC day of the month, YYYY-MM-DD. */
  start: string;
  /** Total revenue for the month, USD. */
  total: number;
  /** Total revenue for the previous month, USD. */
  previousTotal: number;
  /** Current top 10, using the same display names as the card. */
  rows: ChainRevenueMonthlyCaptionRow[];
};

/** Same spelling as formatSupplyWords: "$34.7 million", "$1.28 billion". */
function spellUsdWords(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)} million`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)} thousand`;
  return `$${Math.round(v)}`;
}

type ChainMention = (name: string) => string;

type MonthlyRankRow = {
  rank: number;
  name: string;
  rankChange: { kind: "up" | "down" | "new"; places?: number } | null;
};

/**
 * A new top-10 entry is tagged with the risers, and #1 stays a plain name.
 * With no new entry, #1 and the risers are tagged in sentence order.
 * `mention` is createChainMention(): at most 3 "Name (@handle)" tags.
 * Bitcoin and any chain with no approved handle stay plain. A name past
 * the tag budget stays plain too.
 */
function monthlyRankSentence(rows: ChainRevenueMonthlyCaptionRow[], mention: ChainMention) {
  const ordered: MonthlyRankRow[] = rows
    .filter((row) => Number.isFinite(Number(row.rank)) && String(row.name || "").trim())
    .map((row) => ({
      rank: Number(row.rank),
      name: String(row.name).trim(),
      rankChange: row.rankChange || null,
    }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const leader = ordered.find((row) => row.rank === 1);
  if (!leader) throw new Error("Chain revenue monthly caption requires the #1 chain.");
  const tookTop = leader.rankChange?.kind === "up" || leader.rankChange?.kind === "new";
  const risers = ordered
    .filter((row) => row.rank > 1 && row.rank <= 10 && row.rankChange?.kind === "up")
    .slice(0, 2);
  const newEntries = ordered.filter((row) => row.rank >= 1 && row.rank <= 10 && row.rankChange?.kind === "new");
  const highestNew = newEntries[0];
  const entrant = highestNew && highestNew.rank !== 1 ? highestNew : null;
  const taggable = entrant ? [...risers, entrant] : [leader, ...risers];
  const labels = new Map<MonthlyRankRow, string>();
  for (const row of taggable) labels.set(row, mention(row.name));
  const shown = (row: MonthlyRankRow) => labels.get(row) ?? row.name;
  const leaderClause = tookTop ? `${shown(leader)} took the top spot` : `${shown(leader)} stayed on top`;
  const riserClause = risers
    .map((row, index) => `${shown(row)} ${index === 0 ? "climbed" : "rose"} to #${row.rank}`)
    .join(" and ");
  const entrantClause = entrant ? `${shown(entrant)} entered the top 10 at #${entrant.rank}` : "";
  if (riserClause && entrantClause) return `${leaderClause}, while ${riserClause}, and ${entrantClause}.`;
  if (riserClause) return `${leaderClause}, while ${riserClause}.`;
  if (entrantClause) return `${leaderClause}, while ${entrantClause}.`;
  if (tookTop || newEntries.length) return `${leaderClause}.`;
  return `${leaderClause}, and the top 10 remained unchanged.`;
}

/**
 * Two sentences for the monthly X post. The weekly caption is unchanged.
 * Names are the card's display names. Pass createChainMention() from
 * lib/share/chain-x-handles.ts. This does not estimate ranks.
 */
export function buildChainRevenueMonthlyCaption(
  input: ChainRevenueMonthlyCaptionInput,
  mention: ChainMention = (name) => name,
) {
  const parsed = parts(String(input?.start || ""));
  const total = Number(input?.total);
  const previous = Number(input?.previousTotal);
  if (!Number.isFinite(total) || total < 0) {
    throw new Error("Chain revenue monthly caption requires this month's total.");
  }
  if (!Number.isFinite(previous) || previous <= 0) {
    throw new Error("Chain revenue monthly caption requires the previous month's total.");
  }
  const rows = Array.isArray(input?.rows) ? input.rows : [];
  const month = FULL_MONTHS[parsed.month];
  const priorMonth = FULL_MONTHS[(parsed.month + 11) % 12];
  const pct = Math.round(((total - previous) / previous) * 100);
  const move = pct > 0 ? `up ${pct}%` : pct < 0 ? `down ${Math.abs(pct)}%` : "unchanged";
  const first = `Blockchains generated ${spellUsdWords(total)} in revenue in ${month}, ${move} from ${priorMonth}.`;
  return `${first} ${monthlyRankSentence(rows, mention)}`;
}
