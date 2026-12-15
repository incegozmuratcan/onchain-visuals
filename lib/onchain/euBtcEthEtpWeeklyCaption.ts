import { chainXHandle } from "@/lib/share/chain-x-handles";
import { flowWord, formatCaptionWeekRange, spellUsdWords } from "./btcEthEtfWeeklyCaption";

type InflowFund = {
  issuer?: string;
  name?: string;
  flow?: number;
};

type Panel = {
  asset?: string;
  netFlow?: number | null;
  inflowFunds?: InflowFund[];
};

type Board = {
  monday?: string;
  friday?: string;
  panels?: Panel[];
};

type HandleLookup = (name: string) => string | null;

/**
 * Issuers of the largest inflow funds, at most 3, from the approved handle list.
 * Bitcoin is never tagged. A fund with no approved handle is skipped.
 */
export function euInflowIssuerHandles(funds: InflowFund[], lookup: HandleLookup = chainXHandle) {
  const sorted = [...funds]
    .filter((fund) => Number(fund.flow) > 0)
    .sort((a, b) => Number(b.flow) - Number(a.flow) || String(a.name).localeCompare(String(b.name)));
  const handles: string[] = [];
  const seen = new Set<string>();
  for (const fund of sorted) {
    if (handles.length >= 3) break;
    const handle = lookup(String(fund.name || "")) || lookup(String(fund.issuer || ""));
    if (!handle || seen.has(handle.toLowerCase())) continue;
    seen.add(handle.toLowerCase());
    handles.push(`@${handle}`);
  }
  return handles;
}

function panelNet(board: Board, asset: "BTC" | "ETH") {
  const panel = (board.panels || []).find((row) => String(row.asset || "").toUpperCase() === asset);
  const net = Number(panel?.netFlow);
  if (!panel || !Number.isFinite(net)) {
    throw new Error(`EU BTC+ETH ETP caption requires a numeric ${asset} net flow.`);
  }
  return net;
}

/**
 * One sentence for every case, then a blank line and the issuer handles of the
 * top inflow funds when the approved list has them.
 */
export function buildEuBtcEthEtpWeeklyCaption(board: Board, lookup: HandleLookup = chainXHandle) {
  if (!board?.monday || !board?.friday) throw new Error("EU BTC+ETH ETP caption requires the week.");
  const btc = panelNet(board, "BTC");
  const eth = panelNet(board, "ETH");
  const range = formatCaptionWeekRange(board.monday, board.friday);
  const sentence = `European Bitcoin ETPs recorded ${spellUsdWords(btc)} in net ${flowWord(btc)} during the week of ${range}, while European Ethereum ETPs saw ${spellUsdWords(eth)} in net ${flowWord(eth)} over the same week.`;
  const funds = (board.panels || []).flatMap((panel) => panel.inflowFunds || []);
  const handles = euInflowIssuerHandles(funds, lookup);
  if (!handles.length) return sentence;
  return `${sentence}\n\n${handles.join(" ")}`;
}
