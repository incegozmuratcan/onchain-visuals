/**
 * Protocol Revenue X captions. Amounts spell million/billion. No hashtags,
 * cashtags, or emoji. At most 3 "Name (@handle)" tags. Bitcoin is never tagged.
 */

import { createChainMention } from "@/lib/share/chain-x-handles";
import type { ProtocolRevenueKind, ProtocolRevenueRow } from "./protocolRevenue";
import { protocolRevenueCopy } from "./protocolRevenue";

type Mention = (name: string) => string;

function spellUsdWords(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)} million`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)} thousand`;
  return `$${Math.round(v)}`;
}

function spellYearUsd(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(0)} million`;
  return spellUsdWords(v);
}

export type ProtocolRevenueCaptionInput = {
  kind: ProtocolRevenueKind;
  start: string;
  end: string;
  total: number;
  previousTotal: number;
  protocolCount: number;
  rows: Pick<ProtocolRevenueRow, "rank" | "slug" | "name" | "value">[];
  priorLeader: string | null;
  tether: number;
  circle: number;
};

function periodPhrase(kind: ProtocolRevenueKind, start: string, end: string) {
  const copy = protocolRevenueCopy(kind, start, end);
  if (kind === "weekly") return `for ${copy.captionRange}`;
  if (kind === "monthly") return `in ${copy.captionRange}`;
  return `in ${copy.captionRange}`;
}

function evenPeriod(start: string) {
  const digits = start.replace(/\D/g, "");
  return Number(digits.slice(-2) || "0") % 2 === 0;
}

/**
 * 7D and 1M use three deterministic cases:
 * (a) new #1 versus the prior period
 * (b) total protocol revenue moved 25% or more
 * (c) otherwise alternate a standard summary and a Tether/Circle reserve-yield frame
 */
export function buildProtocolRevenuePeriodCaption(
  input: ProtocolRevenueCaptionInput,
  mention: Mention = createChainMention(),
) {
  const leader = input.rows[0];
  const second = input.rows[1];
  if (!leader) throw new Error("Protocol revenue caption requires a #1 protocol.");
  const when = periodPhrase(input.kind, input.start, input.end);
  const newLeader = Boolean(input.priorLeader && input.priorLeader !== leader.slug);
  const moved =
    input.previousTotal > 0 && Math.abs((input.total - input.previousTotal) / input.previousTotal) >= 0.25;
  if (newLeader) {
    const secondBit = second
      ? ` ${mention(second.name)} finished #2 with ${spellUsdWords(second.value)}.`
      : "";
    return `${mention(leader.name)} took the top spot in protocol revenue ${when}, keeping ${spellUsdWords(leader.value)}.${secondBit}`.trim();
  }
  if (moved) {
    const pct = Math.round(((input.total - input.previousTotal) / input.previousTotal) * 100);
    const move = pct > 0 ? `up ${pct}%` : `down ${Math.abs(pct)}%`;
    const prior = input.kind === "weekly" ? "the prior week" : "the prior month";
    return `Protocols kept ${spellUsdWords(input.total)} in revenue ${when}, ${move} from ${prior}. ${mention(leader.name)} led with ${spellUsdWords(leader.value)}.`;
  }
  if (evenPeriod(input.start)) {
    const secondBit = second ? ` ${mention(second.name)} was #2 with ${spellUsdWords(second.value)}.` : "";
    return `Protocols kept ${spellUsdWords(input.total)} in revenue ${when}. ${mention(leader.name)} led with ${spellUsdWords(leader.value)}.${secondBit}`.trim();
  }
  return `Tether made ${spellUsdWords(input.tether)} and Circle made ${spellUsdWords(input.circle)} in reserve yield ${when}. Protocols kept ${spellUsdWords(input.total)}, led by ${mention(leader.name)}.`;
}

/**
 * Yearly template matching the approved 2026 structure. If the top issuer did
 * not exceed every protocol combined, the lead sentence falls back cleanly.
 */
export function buildProtocolRevenueYearlyCaption(
  input: ProtocolRevenueCaptionInput,
  mention: Mention = createChainMention(),
) {
  const year = input.start.slice(0, 4);
  const leader = input.rows[0];
  const second = input.rows[1];
  if (!leader) throw new Error("Protocol revenue yearly caption requires a #1 protocol.");
  const topIssuer = Math.max(input.tether, input.circle);
  const lead =
    topIssuer > input.total
      ? `One stablecoin issuer made more money in ${year} than every crypto protocol combined.`
      : `Stablecoin issuers earned reserve yield in ${year}, shown separately from protocol revenue.`;
  const tetherLabel = mention("Tether");
  const issuer = `In reserve yield, ${tetherLabel} made ${spellYearUsd(input.tether)} and Circle made ${spellYearUsd(input.circle)}. All ${input.protocolCount.toLocaleString("en-US")} protocols combined kept ${spellYearUsd(input.total)}.`;
  const secondBit = second
    ? ` and ${mention(second.name)} was #2 with ${spellYearUsd(second.value)}`
    : "";
  const among = `Among protocols, ${mention(leader.name)} led with ${spellYearUsd(leader.value)}${secondBit}.`;
  return `${lead}\n\n${issuer}\n\n${among}`;
}

export function buildProtocolRevenueCaption(
  input: ProtocolRevenueCaptionInput,
  mention: Mention = createChainMention(),
) {
  if (input.kind === "yearly") return buildProtocolRevenueYearlyCaption(input, mention);
  return buildProtocolRevenuePeriodCaption(input, mention);
}
