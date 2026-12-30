import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchText } from './http';
import type { SourceResult } from '../types';
import { refreshTbitSnapshot, tbitFlowMillions, type TbitBook } from './tbit';

export type EtfAsset = 'BTC' | 'ETH';
export type EtfFlowRow = {
  date: string;
  asset: EtfAsset;
  issuer: string;
  ticker: string;
  flowUsd: number | null;
  isTotal: boolean;
  rawValue: string;
  /** Set when a blank cell was filled from somewhere other than Farside. */
  source?: 'override' | '21shares';
};

type ParsedTable = { rows: EtfFlowRow[]; warnings: string[]; score: number; tableIndex: number; totalColumn: number | null };

const URLS = {
  BTC: ['https://farside.co.uk/bitcoin-etf-flow-all-data/', 'https://farside.co.uk/btc/'],
  ETH: ['https://farside.co.uk/ethereum-etf-flow-all-data/'],
} as const;

const issuerMap: Record<string, { ticker: string; issuer: string }> = {
  ibit: { ticker: 'IBIT', issuer: 'BlackRock' },
  blackrock: { ticker: 'IBIT', issuer: 'BlackRock' },
  fbtc: { ticker: 'FBTC', issuer: 'Fidelity' },
  fidelity: { ticker: 'FBTC', issuer: 'Fidelity' },
  bitb: { ticker: 'BITB', issuer: 'Bitwise' },
  bitwise: { ticker: 'BITB', issuer: 'Bitwise' },
  // Same fund. 21Shares renamed ARK 21Shares Bitcoin ETF (ARKB) to
  // 21Shares Bitcoin ETF (TBIT) on 2026-12-15. Farside still heads the
  // column ARKB, so both headers stay.
  arkb: { ticker: 'TBIT', issuer: '21Shares' },
  ark21shares: { ticker: 'TBIT', issuer: '21Shares' },
  ark21share: { ticker: 'TBIT', issuer: '21Shares' },
  tbit: { ticker: 'TBIT', issuer: '21Shares' },
  '21shares': { ticker: 'TBIT', issuer: '21Shares' },
  '21share': { ticker: 'TBIT', issuer: '21Shares' },
  gbtc: { ticker: 'GBTC', issuer: 'Grayscale GBTC' },
  grayscalegbtc: { ticker: 'GBTC', issuer: 'Grayscale GBTC' },
  btc: { ticker: 'BTC', issuer: 'Grayscale Mini' },
  btcm: { ticker: 'BTC', issuer: 'Grayscale Mini' },
  btcmini: { ticker: 'BTC', issuer: 'Grayscale Mini' },
  grayscalemini: { ticker: 'BTC', issuer: 'Grayscale Mini' },
  grayscalebtcmini: { ticker: 'BTC', issuer: 'Grayscale Mini' },
  hodl: { ticker: 'HODL', issuer: 'VanEck' },
  vaneck: { ticker: 'HODL', issuer: 'VanEck' },
  ezbc: { ticker: 'EZBC', issuer: 'Franklin' },
  franklin: { ticker: 'EZBC', issuer: 'Franklin' },
  btco: { ticker: 'BTCO', issuer: 'Invesco Galaxy' },
  invescogalaxy: { ticker: 'BTCO', issuer: 'Invesco Galaxy' },
  btcw: { ticker: 'BTCW', issuer: 'WisdomTree' },
  msbt: { ticker: 'MSBT', issuer: 'Morgan Stanley' },
  wisdomtree: { ticker: 'BTCW', issuer: 'WisdomTree' },
  brrr: { ticker: 'BRRR', issuer: 'Valkyrie' },
  brtc: { ticker: 'BRRR', issuer: 'Valkyrie' },
  valkyrie: { ticker: 'BRRR', issuer: 'Valkyrie' },
  etha: { ticker: 'ETHA', issuer: 'BlackRock' },
  feth: { ticker: 'FETH', issuer: 'Fidelity' },
  ethw: { ticker: 'ETHW', issuer: 'Bitwise' },
  ceth: { ticker: 'CETH', issuer: '21Shares' },
  ethv: { ticker: 'ETHV', issuer: 'VanEck' },
  qeth: { ticker: 'QETH', issuer: 'Invesco Galaxy' },
  ezet: { ticker: 'EZET', issuer: 'Franklin' },
  ethe: { ticker: 'ETHE', issuer: 'Grayscale ETHE' },
  eth: { ticker: 'ETH', issuer: 'Grayscale Mini' },
  ethb: { ticker: 'ETHB', issuer: 'BlackRock Staked' },
  teth: { ticker: 'TETH', issuer: '21Shares' },
  msse: { ticker: 'MSSE', issuer: 'Morgan Stanley' },
};

const knownIssuerKeys = Object.keys(issuerMap);

function keyFor(value: string) { return decode(value).replace(/\*+/g, '').replace(/ETF|Trust|Bitcoin|Ethereum|Fund/gi, '').replace(/[^a-z0-9]/gi, '').toLowerCase(); }
export function normalizeEtfIssuer(value: string) { return normalizeIssuer(value).issuer; }
function normalizeIssuer(value: string) {
  const clean = decode(value).replace(/\*+$/g, '').trim();
  const direct = issuerMap[keyFor(clean)] || issuerMap[clean.toLowerCase()];
  if (direct) return direct;
  const upper = clean.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const fromTicker = issuerMap[upper.toLowerCase()];
  if (fromTicker) return fromTicker;
  return { ticker: upper || clean || 'UNKNOWN', issuer: clean || 'Unknown issuer' };
}
function decode(s: string) { return s.replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/&#8211;|&#8212;|&ndash;|&mdash;|—|–/g,'-').replace(/<br\s*\/?\s*>/gi,' ').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim(); }
function parseDate(input: string): string | null {
  const cleaned = decode(input).replace(/\*/g,'').replace(/^[A-Za-z]+,\s*/, '').trim();
  const parsed = new Date(`${cleaned} UTC`);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0,10);
  const m = cleaned.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) { const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]); return new Date(Date.UTC(y, Number(m[2])-1, Number(m[1]))).toISOString().slice(0,10); }
  return null;
}
export function parseFlowValue(raw: string): number | null {
  let t = decode(raw).replace(/[$,]/g,'').trim();
  if (!t || /^(-|–|—|n\/?a|null|pending|awaiting|tbc|\.)$/i.test(t)) return null;
  const paren = /^\((.*)\)$/.exec(t);
  if (paren) t = paren[1];
  const value = Number(t.replace(/[^\d.-]/g,''));
  if (!Number.isFinite(value)) return null;
  return (paren ? -value : value) * 1_000_000;
}
function cellsFromRow(rowHtml: string) { return [...rowHtml.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => decode(m[1])); }
function splitTables(html: string) { const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]); return tables.length ? tables : [html]; }
function isTotalHeader(value: string) { return /^(total|net\s*flow|net|total\s*net\s*flow|flow)$/i.test(decode(value).replace(/\*/g,'').trim()); }
type ExpectedColumn = string | readonly string[];

// arkb and tbit are one fund. Either header satisfies it, and the other is
// not a second expected column.
const btcExpectedColumns: ExpectedColumn[] = ['ibit','fbtc','bitb',['arkb','tbit','ark21shares','ark21share','21shares','21share'],'gbtc','btc','hodl','ezbc','btco','btcw','brrr','brtc','msbt'];
const ethExpectedColumns: ExpectedColumn[] = ['etha','ethb','feth','ethw','ceth','teth','ethv','qeth','ezet','msse','ethe','eth'];

function columnMatches(header: string, column: ExpectedColumn) {
  const key = keyFor(header);
  const lower = decode(header).toLowerCase();
  const names = typeof column === 'string' ? [column] : column;
  return names.some((name) => name === key || name === lower);
}

function issuerScore(headers: string[], asset: EtfAsset) {
  const expected = asset === 'BTC' ? btcExpectedColumns : ethExpectedColumns;
  const matched = new Set<number>();
  let score = 0;
  for (const header of headers) {
    const index = expected.findIndex((column) => columnMatches(header, column));
    if (index >= 0) {
      if (!matched.has(index)) {
        matched.add(index);
        score += 1;
      }
      continue;
    }
    if (knownIssuerKeys.includes(keyFor(header))) score += 1;
  }
  return score;
}

function fundHeaderRank(header: string) {
  const key = keyFor(header);
  if (key === 'tbit' || key === '21shares' || key === '21share') return 2;
  if (key === 'arkb' || key === 'ark21shares' || key === 'ark21share') return 1;
  return 0;
}

/** One row per fund. A numeric cell wins over a dash. TBIT wins when both are numeric. */
function collapseFundRows(parsed: { row: EtfFlowRow; header: string }[]) {
  const rows: EtfFlowRow[] = [];
  const kept = new Map<string, { row: EtfFlowRow; header: string; index: number }>();
  for (const item of parsed) {
    if (item.row.isTotal) {
      rows.push(item.row);
      continue;
    }
    const key = `${item.row.date}:${item.row.ticker}`;
    const prior = kept.get(key);
    if (!prior) {
      kept.set(key, { ...item, index: rows.length });
      rows.push(item.row);
      continue;
    }
    const priorFlow = finiteFlow(prior.row.flowUsd);
    const nextFlow = finiteFlow(item.row.flowUsd);
    const takeNext = nextFlow !== priorFlow
      ? nextFlow
      : fundHeaderRank(item.header) > fundHeaderRank(prior.header);
    if (!takeNext) continue;
    rows[prior.index] = item.row;
    kept.set(key, { ...item, index: prior.index });
  }
  return rows;
}
function parseSingleTable(table: string, asset: EtfAsset, tableIndex: number): ParsedTable {
  const warnings: string[] = [];
  const tr = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => m[0]);
  if (!tr.length) return { rows: [], warnings: ['No table rows found in Farside HTML.'], score: 0, tableIndex, totalColumn: null };
  const headerIndex = tr.findIndex((rowHtml) => {
    const cells = cellsFromRow(rowHtml);
    if (cells.length <= 2) return false;
    const issuers = issuerScore(cells, asset) >= 2;
    const total = cells.some(isTotalHeader);
    const dated = /date/i.test(cells[0] || "");
    // Current ETH all-data tables label the first column by omission and put tickers plus Total on one row.
    return (dated && (total || issuers)) || (issuers && total);
  });
  if (headerIndex < 0) return { rows: [], warnings: ['No Date + issuer ETF table header found.'], score: 0, tableIndex, totalColumn: null };
  const headerCells = cellsFromRow(tr[headerIndex]);
  const dataHeaders = headerCells.slice(1);
  const totalIdx = dataHeaders.findIndex(isTotalHeader);
  const parsedCells: { row: EtfFlowRow; header: string }[] = [];
  let parsedValues = 0;
  let skippedRows = 0;
  for (const rowHtml of tr.slice(headerIndex + 1)) {
    const cells = cellsFromRow(rowHtml);
    if (cells.length < 2) continue;
    const date = parseDate(cells[0]);
    if (!date) { if (cells[0] && !/total|date/i.test(cells[0])) skippedRows++; continue; }
    // A short row omitted the trailing issuer or total cells. Those cells are
    // missing, not zero, so they are stored as null and fail the completeness gate.
    for (let i = 1; i < headerCells.length; i++) {
      const header = dataHeaders[i - 1] || `col_${i}`;
      const raw = i < cells.length ? cells[i] : "";
      const isTotal = i - 1 === totalIdx || isTotalHeader(header);
      const value = parseFlowValue(raw);
      if (value != null) parsedValues++;
      else if (raw && !/^(-|n\/?a|pending|awaiting|tbc|\.)$/i.test(raw)) warnings.push(`Unknown ETF value for ${header} on ${date}`);
      const normalized = isTotal ? { ticker: 'Total', issuer: 'Total' } : normalizeIssuer(header);
      parsedCells.push({ header, row: { date, asset, issuer: normalized.issuer, ticker: normalized.ticker, flowUsd: value, isTotal, rawValue: raw } });
    }
  }
  const rows = collapseFundRows(parsedCells);
  if (skippedRows) warnings.push(`Skipped ${skippedRows} non-date Farside rows.`);
  const totalRows = rows.filter((r) => r.isTotal).length;
  const uniqueDates = new Set(rows.map((r) => r.date)).size;
  const score = parsedValues + totalRows * 5 + uniqueDates * 2 + issuerScore(dataHeaders, asset) * 10;
  return { rows, warnings, score, tableIndex, totalColumn: totalIdx >= 0 ? totalIdx + 1 : null };
}
export type EtfSessionFill = {
  date: string | null;
  complete: boolean;
  missingTickers: string[];
  totalReady: boolean;
};

function finiteFlow(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value);
}

function issuersOn(rows: EtfFlowRow[], day: string) {
  const byTicker = new Map<string, EtfFlowRow>();
  for (const row of rows) {
    if (row.date !== day || row.isTotal) continue;
    const prior = byTicker.get(row.ticker);
    if (!prior || (prior.flowUsd == null && row.flowUsd != null)) byTicker.set(row.ticker, row);
  }
  return byTicker;
}

function isPlaceholderDay(rows: EtfFlowRow[], day: string) {
  const issuers = issuersOn(rows, day);
  return !issuers.size || [...issuers.values()].every((row) => !finiteFlow(row.flowUsd));
}

const emptySession: EtfSessionFill = { date: null, complete: false, missingTickers: [], totalReady: false };

/**
 * One session row. Expected tickers are the cells on this date plus the
 * previous row, so a column Farside dropped still counts as missing.
 * Explicit 0 is filled. A dash, blank, or missing cell is not, unless
 * applyFarsideOverrides already filled that '-' or blank.
 */
export function assessEtfSession(rows: EtfFlowRow[], date: string, previous: string | null): EtfSessionFill {
  const latest = issuersOn(rows, date);
  const expected = new Set(latest.keys());
  if (previous) {
    for (const ticker of issuersOn(rows, previous).keys()) expected.add(ticker);
  }
  const missingTickers = [...expected].filter((ticker) => !finiteFlow(latest.get(ticker)?.flowUsd)).sort();
  const totalReady = rows.some((row) => row.date === date && row.isTotal && finiteFlow(row.flowUsd));
  return {
    date,
    complete: expected.size > 0 && missingTickers.length === 0 && totalReady,
    missingTickers,
    totalReady,
  };
}

/**
 * Every row that has started to print, oldest first. A trailing (or middle)
 * shell of only dashes is omitted: dashes are not zeros, and that shell is
 * not a session.
 */
export function assessEtfSessions(rows: EtfFlowRow[]): EtfSessionFill[] {
  const dates = [...new Set(rows.map((row) => row.date))].sort();
  const sessions: EtfSessionFill[] = [];
  for (let index = 0; index < dates.length; index += 1) {
    if (isPlaceholderDay(rows, dates[index])) continue;
    sessions.push(assessEtfSession(rows, dates[index], index > 0 ? dates[index - 1] : null));
  }
  return sessions;
}

/**
 * The newest row that actually has issuer numbers.
 * Farside often appends the next date as dashes with a total of 0.0 before
 * that print exists. That shell is not a session. A row that has started to
 * print (at least one real issuer number, including an explicit 0) is the
 * session, and every issuer cell plus the total must be a real number or it
 * is incomplete.
 */
export function assessLatestEtfSession(rows: EtfFlowRow[]): EtfSessionFill {
  const dates = [...new Set(rows.map((row) => row.date))].sort();
  if (!dates.length) return emptySession;
  let index = dates.length - 1;
  while (index > 0 && isPlaceholderDay(rows, dates[index])) index -= 1;
  if (isPlaceholderDay(rows, dates[index])) return emptySession;
  return assessEtfSession(rows, dates[index], index > 0 ? dates[index - 1] : null);
}

export type FarsideOverrides = Record<EtfAsset, Record<string, Record<string, number>>>;

function emptyOverrides(): FarsideOverrides {
  return { BTC: {}, ETH: {} };
}

function sanitizeOverrides(parsed: unknown): FarsideOverrides {
  const out = emptyOverrides();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  const source = parsed as Record<string, unknown>;
  for (const asset of ['BTC', 'ETH'] as const) {
    const days = source[asset];
    if (!days || typeof days !== 'object' || Array.isArray(days)) continue;
    for (const [date, cells] of Object.entries(days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !cells || typeof cells !== 'object' || Array.isArray(cells)) continue;
      const day: Record<string, number> = {};
      for (const [ticker, value] of Object.entries(cells)) {
        if (!ticker || ticker.startsWith('_')) continue;
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        day[ticker.toLowerCase()] = value;
      }
      if (Object.keys(day).length) out[asset][date] = day;
    }
  }
  return out;
}

let cachedOverrides: FarsideOverrides | null = null;

function overrideFiles(): string[] {
  // Tests point this at their own file so real overrides do not change results.
  if (process.env.FARSIDE_OVERRIDES_FILE) return [process.env.FARSIDE_OVERRIDES_FILE];
  const files: string[] = [];
  try {
    const here = fileURLToPath(import.meta.url);
    files.push(join(dirname(here), '..', '..', '..', 'data', 'farside-overrides.json'));
  } catch {
    // Unit tests load this module from a data: URL, which has no file path.
  }
  files.push(join(process.cwd(), 'data', 'farside-overrides.json'));
  let dir = process.cwd();
  for (let depth = 0; depth < 4; depth += 1) {
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
    files.push(join(dir, 'data', 'farside-overrides.json'));
  }
  return files;
}

function loadFarsideOverrides(): FarsideOverrides {
  if (cachedOverrides) return cachedOverrides;
  for (const file of overrideFiles()) {
    try {
      if (!existsSync(file)) continue;
      cachedOverrides = sanitizeOverrides(JSON.parse(readFileSync(file, 'utf8')));
      return cachedOverrides;
    } catch {
      // Try the next candidate. A missing file leaves the parsed cells unchanged.
    }
  }
  cachedOverrides = emptyOverrides();
  return cachedOverrides;
}

function isDashOrBlank(raw: string) {
  const text = decode(raw).trim();
  return text === '' || /^[-–—]$/.test(text);
}

// File keys are the canonical ticker. arkb still fills TBIT when that is the key on disk.
const OVERRIDE_KEY_ALIASES: Record<string, readonly string[]> = {
  tbit: ['tbit', 'arkb'],
  arkb: ['tbit', 'arkb'],
};

function overrideMillions(day: Record<string, number> | undefined, ticker: string) {
  if (!day) return undefined;
  const key = ticker.toLowerCase();
  const names = OVERRIDE_KEY_ALIASES[key] || [key];
  for (const name of names) {
    const value = day[name];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return undefined;
}

/**
 * Sum the issuer cells into the Total row. Farside's printed total ignores a
 * cell it left blank, so any day we fill must be added up again. Tenths of a
 * million avoid binary drift (0.1 = 100_000 dollars). A day that still has a
 * blank issuer keeps the printed total.
 */
function recomputeTotalFromIssuers(
  rows: EtfFlowRow[],
  asset: EtfAsset,
  date: string,
  log: (line: string) => void,
) {
  const issuers = rows.filter((row) => row.asset === asset && row.date === date && !row.isTotal);
  if (!issuers.length || issuers.some((row) => !finiteFlow(row.flowUsd))) return;
  const tenths = issuers.reduce((acc, row) => acc + Math.round(Number(row.flowUsd) / 100_000), 0);
  const sum = tenths * 100_000;
  const total = rows.find((row) => row.asset === asset && row.date === date && row.isTotal);
  if (!total) return;
  if (total.flowUsd === sum) return;
  total.flowUsd = sum;
  total.rawValue = String(sum / 1_000_000);
  log(`total recomputed: ${asset} ${date} = ${sum / 1_000_000}`);
}

/**
 * Fill issuer cells Farside left as '-' or blank. Values in the override file
 * are US$ millions. A printed number, including an explicit 0, is kept. When
 * a fill lands, the total is recomputed from the fund values. Farside's Total
 * column does not include the cell it left blank. A dash-only shell is left
 * alone so it does not become a session. Daily, weekly, and monthly gates all
 * read these rows.
 */
export function applyFarsideOverrides(
  rows: EtfFlowRow[],
  asset: EtfAsset,
  overrides: FarsideOverrides = loadFarsideOverrides(),
  log: (line: string) => void = console.log,
): EtfFlowRow[] {
  const days = overrides?.[asset] || {};
  const printed = new Set<string>();
  for (const row of rows) {
    if (row.asset === asset && !row.isTotal && finiteFlow(row.flowUsd)) printed.add(row.date);
  }
  const touched = new Set<string>();
  for (const row of rows) {
    if (row.isTotal || row.asset !== asset || !printed.has(row.date)) continue;
    const millions = overrideMillions(days[row.date], row.ticker);
    if (typeof millions !== 'number' || !Number.isFinite(millions)) continue;
    if (finiteFlow(row.flowUsd) || !isDashOrBlank(row.rawValue)) continue;
    row.flowUsd = millions * 1_000_000;
    row.rawValue = String(millions);
    row.source = 'override';
    touched.add(row.date);
    log(`override used: ${asset} ${row.ticker.toLowerCase()} ${row.date} = ${millions}`);
  }
  for (const date of touched) recomputeTotalFromIssuers(rows, asset, date, log);
  return rows;
}

/**
 * Fill a blank BTC TBIT cell from the 21Shares share count.
 * A printed Farside value or a manual override already on the row wins.
 * The page only describes one session, so this runs only when that as-of
 * date is D and both D and the previous NYSE session are in the snapshot.
 * Otherwise the cell stays blank and the card keeps waiting.
 */
export function applyTbitFallback(
  rows: EtfFlowRow[],
  snapshots: TbitBook,
  pageAsOf: string | null,
  log: (line: string) => void = console.log,
) {
  if (!pageAsOf || !/^\d{4}-\d{2}-\d{2}$/.test(pageAsOf)) return rows;
  const millions = tbitFlowMillions(snapshots, pageAsOf);
  let filled = false;
  let waited = false;
  for (const row of rows) {
    if (row.asset !== 'BTC' || row.isTotal || row.ticker !== 'TBIT' || row.date !== pageAsOf) continue;
    if (finiteFlow(row.flowUsd) || !isDashOrBlank(row.rawValue)) continue;
    if (typeof millions !== 'number') {
      waited = true;
      continue;
    }
    row.flowUsd = Math.round(millions * 1_000_000);
    row.rawValue = millions.toFixed(1);
    row.source = '21shares';
    filled = true;
    log(`tbit fallback: BTC tbit ${row.date} = ${millions.toFixed(1)} source=21shares`);
  }
  if (waited && !filled) log(`tbit fallback waiting: BTC tbit ${pageAsOf} source=21shares`);
  if (filled) recomputeTotalFromIssuers(rows, 'BTC', pageAsOf, log);
  return rows;
}

export function parseFarsideEtfTable(html: string, asset: EtfAsset): { rows: EtfFlowRow[]; warnings: string[] } {
  const parsed = splitTables(html).map((table, index) => parseSingleTable(table, asset, index)).sort((a, b) => b.score - a.score)[0];
  if (!parsed || !parsed.rows.length) return { rows: [], warnings: ['ETF table not found in Farside HTML.'] };
  applyFarsideOverrides(parsed.rows, asset);
  const validValues = parsed.rows.filter((r) => r.flowUsd != null).length;
  const totalValues = parsed.rows.filter((r) => r.isTotal && r.flowUsd != null).length;
  const warnings = [...parsed.warnings];
  if (!totalValues) warnings.push('No Total/Net Flow column with parsed values was found.');
  if (!validValues) warnings.push(`No ${asset} ETF flow values parsed.`);
  if (parsed.tableIndex > 0) warnings.push(`Selected Farside table ${parsed.tableIndex + 1} after scanning all tables.`);
  return { rows: parsed.rows, warnings };
}
function extractBtcAllDataLink(html: string) {
  const hrefs = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]);
  const match = hrefs.find((h) => /bitcoin-etf-flow-all-data|btc.*all-data/i.test(h));
  if (!match) return null;
  return new URL(match, 'https://farside.co.uk/').toString();
}
export async function fetchEtfFlows(asset: EtfAsset): Promise<SourceResult<{ rows: EtfFlowRow[]; warnings: string[] }>> {
  let tbitPage: { pageAsOf: string | null; snapshots: TbitBook } | null = null;
  if (asset === 'BTC') {
    // A failed issuer-page fetch leaves Farside cells as they are.
    tbitPage = await refreshTbitSnapshot();
  }
  const candidates = [...URLS[asset]];
  let lastError: string | null = null;
  for (const url of candidates) {
    try {
      const html = await fetchText(url, { timeoutMs: 10000, retries: 2, headers: { 'user-agent': 'Mozilla/5.0 (compatible; OnchainVisuals/1.0; +https://onchain-visuals.local)' } });
      const preferred = asset === 'BTC' ? extractBtcAllDataLink(html) : null;
      if (preferred && !candidates.includes(preferred as any)) candidates.unshift(preferred as any);
      const parsed = parseFarsideEtfTable(html, asset);
      if (asset === 'BTC' && tbitPage) applyTbitFallback(parsed.rows, tbitPage.snapshots, tbitPage.pageAsOf);
      if (!parsed.rows.some((r)=>r.flowUsd !== null)) throw new Error(`No ${asset} ETF flow values parsed`);
      if (!parsed.rows.some((r)=>r.isTotal && r.flowUsd !== null)) throw new Error(`${asset} ETF Total/Net Flow column not parsed`);
      return { ok:true, data:parsed, source:'Farside Investors', url, rowsFetched: parsed.rows.length, warnings: parsed.warnings };
    } catch(error:any){ lastError = error?.message || `${asset} Farside fetch failed`; }
  }
  return { ok:false, source:'Farside Investors', url:candidates[0], status:'source_error', message:lastError || `Unexpected Farside layout for ${asset} ETF flows` };
}
export const fetchBtcEtfFlows = () => fetchEtfFlows('BTC');
export const fetchEthEtfFlows = () => fetchEtfFlows('ETH');
