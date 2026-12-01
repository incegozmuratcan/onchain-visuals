type CaptionPanel = {
  asset?: string;
  netFlow?: number | null;
};

const MONTHS = [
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

/** Same spelling as formatSupplyWords: "$423.5 million", "$1.28 billion". */
function spellUsdWords(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)} million`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)} thousand`;
  return `$${Math.round(v)}`;
}

function flowWord(value: number) {
  return value >= 0 ? "inflows" : "outflows";
}

function monthName(range: string) {
  const name = range.split(/\s+/)[0];
  if (!MONTHS.includes(name)) {
    throw new Error(`ETF monthly caption requires a full month name, got ${range || "none"}.`);
  }
  return name;
}

type CaptionSnapshot = {
  title?: string;
  metadata?: {
    captionRange?: string | null;
  };
  series?: { cards?: CaptionPanel[] };
};

function panelByAsset(cards: CaptionPanel[], asset: "BTC" | "ETH") {
  return cards.find((panel) => String(panel.asset || "").toUpperCase() === asset);
}

/**
 * One sentence. The month name comes from the label already drawn on the card
 * ("October 2026" → "October"). Amounts are absolute. Zero or positive is
 * "inflows"; negative is "outflows". No leader fund, cashtag, hashtag, or Bitcoin tag.
 */
export function buildBtcEthEtfMonthlyCaption(snapshot: CaptionSnapshot) {
  const range = String(snapshot.metadata?.captionRange || "").trim();
  if (!range) throw new Error("ETF monthly caption requires a month label.");
  const month = monthName(range);
  const cards = snapshot.series?.cards || [];
  const nets: Record<"BTC" | "ETH", number> = { BTC: NaN, ETH: NaN };
  for (const asset of ["BTC", "ETH"] as const) {
    const panel = panelByAsset(cards, asset);
    if (!panel) throw new Error(`ETF monthly caption requires a ${asset} panel.`);
    const net = Number(panel.netFlow);
    if (!Number.isFinite(net)) throw new Error(`ETF monthly caption requires a numeric ${asset} net flow.`);
    nets[asset] = net;
  }
  return `US spot Bitcoin ETFs recorded ${spellUsdWords(nets.BTC)} in net ${flowWord(nets.BTC)} during the month of ${month}, while US spot Ethereum ETFs saw ${spellUsdWords(nets.ETH)} in net ${flowWord(nets.ETH)} over the same month.`;
}
