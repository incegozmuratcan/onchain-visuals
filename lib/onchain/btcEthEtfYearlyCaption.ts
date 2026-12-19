/**
 * US BTC + ETH ETF yearly caption. Never tags Bitcoin. No extra parentheses.
 * Amounts spell million/billion.
 */

function spellUsdWords(value: number) {
  const v = Math.abs(Number(value) || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(0)} million`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)} thousand`;
  return `$${Math.round(v)}`;
}

function signedNet(value: number) {
  if (value > 0) return `${spellUsdWords(value)} in inflows`;
  if (value < 0) return `${spellUsdWords(value)} in outflows`;
  return "no net flow";
}

export type EtfYearlyCaptionInput = {
  year: string;
  priorYear: string;
  btcNet: number;
  ethNet: number;
  priorBtcNet: number;
  priorEthNet: number;
  btcQ3: number;
  ethQ3: number;
  btcQ4: number;
  ethQ4: number;
  standout?: { ticker: string; name: string; value: number } | null;
};

export function buildBtcEthEtfYearlyCaption(input: EtfYearlyCaptionInput) {
  const priorCombined = input.priorBtcNet + input.priorEthNet;
  const combined = input.btcNet + input.ethNet;
  const lead = `US spot Bitcoin and Ethereum ETFs swung from ${signedNet(priorCombined)} in ${input.priorYear} to ${signedNet(combined)} in ${input.year}.`;
  const q3 = input.btcQ3 + input.ethQ3;
  const q4 = input.btcQ4 + input.ethQ4;
  const rebound = q3 > 0 && q4 < 0 ? ", with a strong Q3 rebound erased in Q4" : "";
  const body = `Bitcoin ETFs finished ${input.btcNet < 0 ? "down" : "up"} ${spellUsdWords(input.btcNet)} and Ethereum ETFs ${input.ethNet < 0 ? "dropped" : "added"} ${spellUsdWords(input.ethNet)}${rebound}.`;
  const standout = input.standout && input.standout.value > 0
    ? `${input.standout.name}'s ${input.standout.ticker === "ETHB" ? "staked ETHB" : input.standout.ticker} stood out as a rare bright spot, adding ${spellUsdWords(input.standout.value)}.`
    : "";
  return standout ? `${lead}\n\n${body}\n\n${standout}` : `${lead}\n\n${body}`;
}
