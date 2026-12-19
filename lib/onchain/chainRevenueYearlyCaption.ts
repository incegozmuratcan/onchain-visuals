/**
 * Chain Revenue yearly caption. Max 3 tags, no extra parentheses, amounts
 * spelled million/billion. Bitcoin is never tagged.
 */

import { createChainMention } from "@/lib/share/chain-x-handles";

type Mention = (name: string) => string;

function spellUsdWords(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)} million`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)} thousand`;
  return `$${Math.round(v)}`;
}

export type ChainRevenueYearlyCaptionInput = {
  year: string;
  total: number;
  previousTotal: number;
  chainCount: number;
  rows: { rank: number; slug?: string; name: string; value: number; rankChange?: { kind: string } | null }[];
};

export function buildChainRevenueYearlyCaption(
  input: ChainRevenueYearlyCaptionInput,
  mention: Mention = createChainMention(),
) {
  const leader = input.rows.find((row) => row.rank === 1);
  const second = input.rows.find((row) => row.rank === 2);
  if (!leader) throw new Error("Chain revenue yearly caption requires the #1 chain.");
  const share = input.total > 0 ? (leader.value / input.total) * 100 : 0;
  const lead =
    share > 50
      ? `One blockchain captured more than half of all chain revenue in ${input.year}.`
      : `${leader.name} led chain revenue in ${input.year}.`;
  let change = "";
  if (input.previousTotal > 0) {
    const pct = Math.round(((input.total - input.previousTotal) / input.previousTotal) * 100);
    if (pct < 0) change = `, as total chain revenue fell ${Math.abs(pct)}% from ${Number(input.year) - 1}`;
    else if (pct > 0) change = `, as total chain revenue rose ${pct}% from ${Number(input.year) - 1}`;
  }
  const body = `${mention(leader.name)} made ${spellUsdWords(leader.value)} out of ${spellUsdWords(input.total)} across ${input.chainCount} chains, ${share.toFixed(1)}% of the total${change}.`;
  const third = input.rows.find((row) => row.rank === 3);
  const sixth = input.rows.find((row) => row.rank === 6);
  const seventh = input.rows.find((row) => row.rank === 7);
  const debut = input.rows.find((row) => row.rankChange?.kind === "new" && row.rank > 1);
  const bits: string[] = [];
  if (second) bits.push(`${second.name} finished #2 with ${spellUsdWords(second.value)}`);
  if (debut && third && debut.rank !== 3) {
    bits.push(`${mention(debut.name)} debuted at #${debut.rank}`);
  } else if (debut && third) {
    const fourth = input.rows.find((row) => row.rank === 4);
    const fifth = input.rows.find((row) => row.rank === 5);
    const ahead = [fourth?.name, fifth?.name].filter(Boolean).join(" and ");
    bits.push(
      ahead
        ? `${mention(debut.name)} debuted at #${debut.rank} ahead of ${ahead}`
        : `${mention(debut.name)} debuted at #${debut.rank}`,
    );
  }
  if (sixth && seventh && sixth.value > seventh.value) {
    bits.push(`${mention(sixth.name)} topped ${seventh.name} for #6`);
  }
  const close = bits.length
    ? `${bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")}, and ${bits[bits.length - 1]}`}.`
    : "";
  return close ? `${lead}\n\n${body}\n\n${close}` : `${lead}\n\n${body}`;
}
