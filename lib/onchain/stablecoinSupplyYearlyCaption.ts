/**
 * Stablecoin supply yearly caption. Zero extra parentheses, max 3 tags,
 * amounts spelled million/billion.
 */

import { createChainMention } from "@/lib/share/chain-x-handles";
import { formatSupplyWords } from "./stablecoinSupply";

type Mention = (name: string) => string;

export type StablecoinYearlyCaptionInput = {
  year: string;
  total: number;
  previousTotal: number;
  totalChange: number;
  highlight: { name: string; change: number; value: number };
  rows: { rank: number; name: string; value: number; change: number; percentValue?: number | null; rankChange?: { kind: string } | null }[];
};

export function buildStablecoinSupplyYearlyCaption(
  input: StablecoinYearlyCaptionInput,
  mention: Mention = createChainMention(),
) {
  const left = input.totalChange < 0;
  const lead = left
    ? `${formatSupplyWords(input.totalChange)} in stablecoins left crypto in ${input.year}.`
    : input.totalChange > 0
      ? `${formatSupplyWords(input.totalChange)} in stablecoins entered crypto in ${input.year}.`
      : `Stablecoin supply was unchanged in ${input.year} at ${formatSupplyWords(input.total)}.`;
  const loser = [...input.rows].sort((a, b) => a.change - b.change)[0];
  const gainer = input.highlight;
  const move = loser && loser.change < 0
    ? `${loser.name} lost ${formatSupplyWords(loser.change)} to ${formatSupplyWords(loser.value)}, while ${mention(gainer.name)} led all gainers by adding ${formatSupplyWords(gainer.change)} to ${formatSupplyWords(gainer.value)}.`
    : `${mention(gainer.name)} led all gainers by adding ${formatSupplyWords(gainer.change)} to ${formatSupplyWords(gainer.value)}.`;
  const climbers = input.rows.filter((row) => row.rankChange?.kind === "up").slice(0, 2);
  const dropped = input.rows.find((row) => (row.percentValue || 0) <= -0.5);
  const bits: string[] = [];
  if (climbers[0]) bits.push(`${mention(climbers[0].name)} overtook the chain above it for #${climbers[0].rank}`);
  if (climbers[1]) bits.push(`${mention(climbers[1].name)} moved into #${climbers[1].rank}`);
  if (dropped && dropped.percentValue != null) {
    bits.push(`${dropped.name} dropped ${Math.abs(dropped.percentValue * 100).toFixed(1)}%`);
  }
  const close = bits.length
    ? `${bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")}, and ${bits[bits.length - 1]}`}.`
    : "";
  return close ? `${lead}\n\n${move}\n\n${close}` : `${lead}\n\n${move}`;
}
