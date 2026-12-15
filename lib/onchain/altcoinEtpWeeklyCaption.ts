import { chainXHandle } from "@/lib/share/chain-x-handles";
import { formatCaptionWeekRange, spellUsdWords } from "./btcEthEtfWeeklyCaption";

type Leader = {
  id?: string;
  name?: string;
  flow?: number;
};

type Board = {
  monday?: string;
  friday?: string;
  inflowLeaders?: Leader[];
  totalOutflow?: number | null;
};

type HandleLookup = (name: string) => string | null;

function leaders(board: Board) {
  return [...(board.inflowLeaders || [])]
    .filter((row) => Number(row.flow) > 0 && row.name)
    .sort((a, b) => Number(b.flow) - Number(a.flow) || String(a.name).localeCompare(String(b.name)));
}

/** The caption says XRP. The card can still use the longer display name. */
export function altcoinCaptionName(row: Leader) {
  const id = String(row.id || "").toLowerCase();
  const name = String(row.name || "").toLowerCase();
  if (id === "xrp" || name === "ripple" || name === "xrp") return "XRP";
  return String(row.name || "");
}

function coinHandle(row: Leader, lookup: HandleLookup) {
  return lookup(altcoinCaptionName(row)) || lookup(String(row.name || "")) || lookup(String(row.id || ""));
}

/**
 * Only inflows are named. Coin names stay plain in the sentence. Handles of
 * those coins, at most 3, sit on their own line and only when the approved
 * list has them. Zero inflows has no handle line.
 */
export function buildAltcoinEtpWeeklyCaption(board: Board, lookup: HandleLookup = chainXHandle) {
  if (!board?.monday || !board?.friday) throw new Error("Altcoin ETP caption requires the week.");
  const range = formatCaptionWeekRange(board.monday, board.friday);
  const top = leaders(board).slice(0, 3);
  if (!top.length) {
    const outflow = Math.abs(Number(board.totalOutflow) || 0);
    return `No new money for altcoins in Europe this week. Investors pulled a net ${spellUsdWords(outflow)} from altcoin ETPs.`;
  }
  const [first, second, third] = top;
  const c1 = altcoinCaptionName(first);
  const c2 = second ? altcoinCaptionName(second) : "";
  const c3 = third ? altcoinCaptionName(third) : "";
  const sentence =
    top.length >= 3
      ? `${c1} was Europe's favorite altcoin this week with ${spellUsdWords(Number(first.flow))}, while ${c2} added ${spellUsdWords(Number(second.flow))} and ${c3} ${spellUsdWords(Number(third.flow))}.`
      : top.length === 2
        ? `European investors picked two altcoins this week: ${c1} with ${spellUsdWords(Number(first.flow))} and ${c2} with ${spellUsdWords(Number(second.flow))}.`
        : `Only one altcoin caught Europe's attention this week: ${c1}, with ${spellUsdWords(Number(first.flow))} in fresh inflows.`;
  const handles = top
    .map((row) => coinHandle(row, lookup))
    .filter((handle): handle is string => Boolean(handle))
    .slice(0, 3)
    .map((handle) => `@${handle}`);
  const weekLine = `Week of ${range}.`;
  if (!handles.length) return `${sentence}\n\n${weekLine}`;
  return `${sentence}\n\n${weekLine}\n\n${handles.join(" ")}`;
}
