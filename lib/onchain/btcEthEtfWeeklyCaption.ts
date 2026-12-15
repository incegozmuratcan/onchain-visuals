type CaptionDay = {
  date?: string | null;
};

type CaptionPanel = {
  asset?: string;
  days?: CaptionDay[];
  netFlow?: number | null;
};

type CaptionSnapshot = {
  title?: string;
  metadata?: {
    captionRange?: string | null;
    tradingDays?: string[] | null;
  };
  series?: { cards?: CaptionPanel[] };
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function panelByAsset(cards: CaptionPanel[], asset: "BTC" | "ETH") {
  return cards.find((panel) => String(panel.asset || "").toUpperCase() === asset);
}

function requirePanel(panel: CaptionPanel | undefined, asset: "BTC" | "ETH") {
  if (!panel) throw new Error(`ETF weekly caption requires a ${asset} panel.`);
  if (!Number.isFinite(Number(panel.netFlow))) {
    throw new Error(`ETF weekly caption requires a numeric ${asset} net flow.`);
  }
  return panel;
}

/** Same spelling as formatSupplyWords: "$423.5 million", "$1.28 billion". */
export function spellUsdWords(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)} million`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)} thousand`;
  return `$${Math.round(v)}`;
}

export function flowWord(value: number) {
  return value >= 0 ? "inflows" : "outflows";
}

function shortDate(date: string, withYear: boolean) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" as const } : {}),
  });
}

/** "Dec 7 – Dec 11". A one-day span names that day once. A cross-year span includes both years. */
export function formatCaptionWeekRange(first: string, last: string) {
  const crossYear = first.slice(0, 4) !== last.slice(0, 4);
  const startLabel = shortDate(first, crossYear);
  const endLabel = shortDate(last, crossYear);
  return first === last ? startLabel : `${startLabel} – ${endLabel}`;
}

function tradingBounds(snapshot: CaptionSnapshot) {
  const listed = (snapshot.metadata?.tradingDays || []).map(String).filter((date) => DATE_RE.test(date));
  if (listed.length) return { first: listed[0], last: listed[listed.length - 1] };
  const days = snapshot.series?.cards?.[0]?.days || [];
  const dates = days.map((day) => String(day?.date || "")).filter((date) => DATE_RE.test(date));
  if (!dates.length) return null;
  return { first: dates[0], last: dates[dates.length - 1] };
}

/**
 * One sentence. The range is the first and last trading day of the week
 * ("Nov 17 – Nov 21"). Short month names. Amounts are absolute. Zero or
 * positive is "inflows"; negative is "outflows". A one-day week names that
 * day once. A week that crosses a year includes both years. No leader fund,
 * cashtag, hashtag, or Bitcoin tag.
 */
export function buildBtcEthEtfWeeklyCaption(snapshot: CaptionSnapshot) {
  const cards = snapshot.series?.cards || [];
  const btc = requirePanel(panelByAsset(cards, "BTC"), "BTC");
  const eth = requirePanel(panelByAsset(cards, "ETH"), "ETH");
  const bounds = tradingBounds(snapshot);
  if (!bounds) throw new Error("ETF weekly caption requires the week's trading days.");
  const range = formatCaptionWeekRange(bounds.first, bounds.last);
  const btcNet = Number(btc.netFlow);
  const ethNet = Number(eth.netFlow);
  return `US spot Bitcoin ETFs recorded ${spellUsdWords(btcNet)} in net ${flowWord(btcNet)} during the week of ${range}, while US spot Ethereum ETFs saw ${spellUsdWords(ethNet)} in net ${flowWord(ethNet)} over the same week.`;
}
