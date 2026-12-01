type CaptionPanel = {
  asset?: string;
  date?: string | null;
  netFlow?: number | null;
  formattedNet?: string;
};

type CaptionSnapshot = {
  title?: string;
  metadata?: {
    latestCompletedDate?: string | null;
    ethLatestCompletedDate?: string | null;
  };
  series?: { cards?: CaptionPanel[] };
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** X counts supplementary-plane emoji as two characters. */
export function xWeightedLength(text: string) {
  let length = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    length += code > 0xffff ? 2 : 1;
  }
  return length;
}

/** "Nov 14": the Farside session date drawn on the card, in UTC. */
function shortDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

function panelByAsset(cards: CaptionPanel[], asset: "BTC" | "ETH") {
  return cards.find((panel) => String(panel.asset || "").toUpperCase() === asset);
}

function completedDate(panel: CaptionPanel, fallback?: string | null) {
  const date = String(panel.date || fallback || "");
  return DATE_RE.test(date) ? date : "";
}

function requirePanel(panel: CaptionPanel | undefined, asset: "BTC" | "ETH") {
  if (!panel) {
    throw new Error(`BTC+ETH ETF caption requires a ${asset} panel.`);
  }
  if (!String(panel.formattedNet || "").trim()) {
    throw new Error(`BTC+ETH ETF caption requires a formatted ${asset} net flow.`);
  }
  if (!Number.isFinite(Number(panel.netFlow))) {
    throw new Error(`BTC+ETH ETF caption requires a numeric ${asset} net flow.`);
  }
  return panel;
}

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

/**
 * One sentence for the combined daily card. The date is the Farside session
 * on the card, because a Monday post carries Friday's session. Amounts are
 * absolute. Zero or positive is "inflows"; negative is "outflows". No leader
 * fund, cashtag, hashtag, or Bitcoin tag. BTC and ETH must be the same session.
 */
export function buildBtcEthEtfDailyCaption(snapshot: CaptionSnapshot) {
  const cards = snapshot.series?.cards || [];
  const btc = requirePanel(panelByAsset(cards, "BTC"), "BTC");
  const eth = requirePanel(panelByAsset(cards, "ETH"), "ETH");
  const btcDate = completedDate(btc, snapshot.metadata?.latestCompletedDate);
  const ethDate = completedDate(eth, snapshot.metadata?.ethLatestCompletedDate);
  if (!btcDate || !ethDate) {
    throw new Error("BTC+ETH ETF caption requires completed BTC and ETH dates.");
  }
  if (btcDate !== ethDate) {
    throw new Error(`BTC+ETH ETF caption requires one session; BTC is ${btcDate} and ETH is ${ethDate}.`);
  }
  const btcNet = Number(btc.netFlow);
  const ethNet = Number(eth.netFlow);
  return `US spot Bitcoin ETFs recorded ${spellUsdWords(btcNet)} in net ${flowWord(btcNet)} on ${shortDate(btcDate)}, while US spot Ethereum ETFs saw ${spellUsdWords(ethNet)} in net ${flowWord(ethNet)} on the same day.`;
}
