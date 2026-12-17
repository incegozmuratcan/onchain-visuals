import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchText } from './http';
import { addDays, isNyseHoliday } from '../btcEthEtfWeek';

/** Issuer page for 21Shares Bitcoin ETF. It publishes only the current session. */
export const TBIT_PAGE_URL = 'https://www.21shares.com/en-us/products-us/tbit';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

export type TbitSnapshot = {
  shares: number;
  nav?: number;
  aum?: number;
  fetchedAt?: string;
};

export type TbitBook = Record<string, TbitSnapshot>;

export type ParsedTbitPage = {
  date: string;
  shares: number;
  nav: number | null;
  aum: number | null;
};

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Half-up to the nearest 0.1, including negatives. */
export function roundTenth(value: number) {
  const scaled = value * 10;
  const rounded = scaled < 0 ? -Math.round(-scaled) : Math.round(scaled);
  return rounded / 10;
}

export function previousNyseSession(isoDate: string): string | null {
  if (!DATE.test(isoDate)) return null;
  let cursor = addDays(isoDate, -1);
  for (let i = 0; i < 12; i += 1) {
    const dow = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6 && !isNyseHoliday(cursor)) return cursor;
    cursor = addDays(cursor, -1);
  }
  return null;
}

function blockText(html: string, element: string) {
  const needle = `data-element="${element}"`;
  const at = html.indexOf(needle);
  if (at < 0) return '';
  // The marker sits inside the opening tag, whose attributes also contain
  // digits (ki3, copy-2). Drop that tag before looking for a number.
  const slice = html.slice(at, at + 900).replace(/^[^>]*>/, '');
  return slice.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
}

function firstNumber(text: string) {
  const match = text.match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!match) return null;
  const value = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}

function numberFor(html: string, element: string) {
  return firstNumber(blockText(html, element));
}

function textNumberAfter(html: string, label: string) {
  const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const at = plain.toLowerCase().indexOf(label.toLowerCase());
  if (at < 0) return null;
  return firstNumber(plain.slice(at, at + 180));
}

/**
 * Read the server-rendered TBIT product page.
 * Shares, NAV, AUM, and the "Value as of" date are the only fields used.
 * A page that does not carry those strings returns null.
 */
export function parseTbitPage(html: string): ParsedTbitPage | null {
  const source = String(html || '');
  const dated = source.match(/Value as of\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i);
  if (!dated) return null;
  const month = MONTHS[dated[1].toLowerCase()];
  const day = Number(dated[2]);
  const year = Number(dated[3]);
  if (!month || day < 1 || day > 31 || year < 2000) return null;
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const shares = numberFor(source, 'ki4-shares-outstanding') ?? textNumberAfter(source, 'SHARES OUTSTANDING');
  const nav = numberFor(source, 'ki3-nav-per-unit') ?? textNumberAfter(source, 'NAV per unit');
  const aum = numberFor(source, 'nav-aum') ?? numberFor(source, 'ki3-net-assets') ?? numberFor(source, 'ki3-aum');
  if (!finite(shares) || shares <= 0 || !Number.isInteger(shares)) return null;
  if (!DATE.test(date)) return null;
  return {
    date,
    shares,
    nav: finite(nav) && nav > 0 ? nav : null,
    aum: finite(aum) && aum > 0 ? aum : null,
  };
}

export function sanitizeTbitBook(parsed: unknown): TbitBook {
  const out: TbitBook = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  for (const [date, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!DATE.test(date) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    if (!finite(row.shares) || row.shares <= 0) continue;
    const snapshot: TbitSnapshot = { shares: row.shares };
    if (finite(row.nav) && row.nav > 0) snapshot.nav = row.nav;
    if (finite(row.aum) && row.aum > 0) snapshot.aum = row.aum;
    if (typeof row.fetchedAt === 'string' && row.fetchedAt.trim()) snapshot.fetchedAt = row.fetchedAt;
    out[date] = snapshot;
  }
  return out;
}

export function tbitSnapshotFiles() {
  const files: string[] = [];
  if (process.env.TBIT_SHARES_FILE) files.push(process.env.TBIT_SHARES_FILE);
  try {
    const here = fileURLToPath(import.meta.url);
    files.push(join(dirname(here), '..', '..', '..', 'data', 'tbit-shares.json'));
  } catch {
    // A data-URL test load has no file path.
  }
  files.push(join(process.cwd(), 'data', 'tbit-shares.json'));
  return files;
}

export function tbitSnapshotFile() {
  for (const file of tbitSnapshotFiles()) {
    if (existsSync(file)) return file;
  }
  return tbitSnapshotFiles().at(-1) || join(process.cwd(), 'data', 'tbit-shares.json');
}

export function readTbitBook(file = tbitSnapshotFile()): TbitBook {
  try {
    if (!existsSync(file)) return {};
    return sanitizeTbitBook(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return {};
  }
}

function snapshotSame(prior: TbitSnapshot | undefined, next: TbitSnapshot) {
  if (!prior) return false;
  return prior.shares === next.shares && (prior.nav ?? null) === (next.nav ?? null) && (prior.aum ?? null) === (next.aum ?? null);
}

export function mergeTbitSnapshot(book: TbitBook, parsed: ParsedTbitPage, fetchedAt: string) {
  const next: TbitSnapshot = { shares: parsed.shares };
  if (parsed.nav != null) next.nav = parsed.nav;
  if (parsed.aum != null) next.aum = parsed.aum;
  const prior = book[parsed.date];
  if (snapshotSame(prior, next)) {
    return { book, changed: false, snapshot: prior as TbitSnapshot };
  }
  next.fetchedAt = fetchedAt;
  const merged: TbitBook = {};
  for (const date of [...Object.keys(book), parsed.date].filter((date) => DATE.test(date)).sort()) {
    merged[date] = date === parsed.date ? next : book[date];
  }
  return { book: merged, changed: true, snapshot: next };
}

export function writeTbitBook(book: TbitBook, file = tbitSnapshotFile()) {
  const ordered = sanitizeTbitBook(book);
  writeFileSync(file, `${JSON.stringify(ordered, null, 2)}\n`);
}

/**
 * Fetch the issuer page and persist the as-of session when shares, NAV, or
 * AUM changed. A failed fetch or an unreadable page leaves the file as it was
 * and returns no as-of date, so the caller keeps waiting.
 */
export async function refreshTbitSnapshot(
  fetchImpl: typeof fetchText = fetchText,
  file = tbitSnapshotFile(),
  log: (line: string) => void = console.log,
): Promise<{ pageAsOf: string | null; snapshots: TbitBook }> {
  const snapshots = readTbitBook(file);
  let html = '';
  try {
    html = await fetchImpl(TBIT_PAGE_URL, {
      timeoutMs: 10000,
      retries: 1,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; OnchainVisuals/1.0; +https://onchain-visuals.local)' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'fetch failed';
    log(`tbit page unavailable: ${message}. Farside cells left unchanged.`);
    return { pageAsOf: null, snapshots };
  }
  const parsed = parseTbitPage(html);
  if (!parsed) {
    log('tbit page parse failed. Farside cells left unchanged.');
    return { pageAsOf: null, snapshots };
  }
  const merged = mergeTbitSnapshot(snapshots, parsed, new Date().toISOString());
  if (!merged.changed) {
    log(`tbit snapshot ${parsed.date} unchanged.`);
    return { pageAsOf: parsed.date, snapshots };
  }
  try {
    writeTbitBook(merged.book, file);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'write failed';
    log(`tbit snapshot not written: ${message}.`);
  }
  log(`tbit snapshot recorded ${parsed.date} shares=${parsed.shares} nav=${parsed.nav ?? ''} aum=${parsed.aum ?? ''} source=21shares`);
  return { pageAsOf: parsed.date, snapshots: merged.book };
}

/**
 * US$ millions for session D.
 * (shares[D] - shares[previous NYSE session]) × nav[D] / 1e6, to 0.1.
 * Null unless both snapshots exist and D has a NAV.
 */
export function tbitFlowMillions(book: TbitBook, date: string): number | null {
  if (!DATE.test(date)) return null;
  const current = book?.[date];
  const previousDate = previousNyseSession(date);
  const previous = previousDate ? book?.[previousDate] : undefined;
  if (!current || !previous || !finite(current.shares) || !finite(previous.shares) || !finite(current.nav)) return null;
  return roundTenth(((current.shares - previous.shares) * current.nav) / 1_000_000);
}
