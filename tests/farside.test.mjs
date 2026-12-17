import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
import { importTs } from './load-ts.mjs';
const week = await importTs('../lib/onchain/btcEthEtfWeek.ts');
const source = await readFile(new URL('../lib/onchain/sources/farside.ts', import.meta.url), 'utf8');
const stubbed = source
  .replace("import { fetchText } from './http';", "const fetchText = async()=>'';")
  .replace(
    "import { refreshTbitSnapshot, tbitFlowMillions, type TbitBook } from './tbit';",
    "const refreshTbitSnapshot = async()=>({ pageAsOf: null, snapshots: {} }); const tbitFlowMillions = () => null;",
  );
const js = ts.transpileModule(stubbed, { compilerOptions:{ module:ts.ModuleKind.ES2022, target:ts.ScriptTarget.ES2022 }}).outputText;
const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

test('Farside BTC parser fixture handles issuer columns, total/net flow, negatives, blanks, and normalization', () => {
  const html = `<html><body><table><tr><td>marketing</td></tr></table><table><tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>BITB</th><th>ARKB</th><th>GBTC</th><th>BTC</th><th>HODL</th><th>EZBC</th><th>BTCO</th><th>BTCW</th><th>BRRR</th><th>Net Flow</th></tr><tr><td>01 Jan 2026</td><td>$1,010.5</td><td>20</td><td>-</td><td>Pending</td><td>(2.5)</td><td></td><td>0.1</td><td>1</td><td>2</td><td>3</td><td>4</td><td>$1,038.1</td></tr><tr><td>02 Jan 2026</td><td>-</td><td></td><td>5</td><td>1</td><td>(10)</td><td>2</td><td></td><td></td><td></td><td></td><td></td><td>(2.0)</td></tr></table></body></html>`;
  const { rows, warnings } = mod.parseFarsideEtfTable(html, 'BTC');
  assert.equal(rows.find((r)=>r.ticker==='IBIT').issuer, 'BlackRock');
  assert.equal(rows.find((r)=>r.ticker==='IBIT').flowUsd, 1_010_500_000);
  assert.equal(rows.find((r)=>r.ticker==='GBTC').issuer, 'Grayscale GBTC');
  assert.equal(rows.find((r)=>r.ticker==='GBTC').flowUsd, -2_500_000);
  assert.equal(rows.find((r)=>r.ticker==='BTC').issuer, 'Grayscale Mini');
  assert.equal(rows.find((r)=>r.date==='2026-01-01' && r.ticker==='TBIT').issuer, '21Shares');
  assert.equal(rows.find((r)=>r.date==='2026-01-01' && r.ticker==='TBIT').flowUsd, null);
  assert.equal(rows.filter((r)=>r.ticker==='ARKB').length, 0);
  assert.equal(rows.find((r)=>r.date==='2026-01-02' && r.ticker==='Total').flowUsd, -2_000_000);
  assert.ok(rows.some((r)=>r.isTotal && Math.abs(r.flowUsd - 1_038_100_000) < 1));
  assert.ok(!warnings.some((w)=>w.includes('No BTC ETF flow values parsed')));
});

test('Farside ETH parser accepts the current all-data header without a Date label', () => {
  const html = `<table><tr><th></th><th>ETHA</th><th>ETHB</th><th>FETH</th><th>TETH</th><th>MSSE</th><th>ETHE</th><th>ETH</th><th>Total</th></tr><tr><td>Fee</td><td>0.25%</td><td>0.25%</td><td>0.25%</td><td>0.21%</td><td>0.14%</td><td>2.50%</td><td>0.15%</td><td></td></tr><tr><td>30 Oct 2026</td><td>(76.6)</td><td>(19.5)</td><td>(3.3)</td><td>0.0</td><td>(0.7)</td><td>(21.5)</td><td>(34.1)</td><td>(155.7)</td></tr><tr><td>02 Nov 2026</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>0.0</td></tr></table>`;
  const { rows } = mod.parseFarsideEtfTable(html, 'ETH');
  assert.equal(rows.find((r)=>r.date==='2026-10-30' && r.ticker==='ETHA').issuer, 'BlackRock');
  assert.equal(rows.find((r)=>r.date==='2026-10-30' && r.ticker==='ETHA').flowUsd, -76_600_000);
  assert.equal(rows.find((r)=>r.date==='2026-10-30' && r.ticker==='ETHB').issuer, 'BlackRock Staked');
  assert.equal(rows.find((r)=>r.date==='2026-10-30' && r.ticker==='TETH').issuer, '21Shares');
  assert.equal(rows.find((r)=>r.date==='2026-10-30' && r.ticker==='MSSE').issuer, 'Morgan Stanley');
  const btcHtml = `<table><tr><th>Date</th><th>IBIT</th><th>MSBT</th><th>Total</th></tr><tr><td>30 Oct 2026</td><td>1.0</td><td>(2.5)</td><td>(1.5)</td></tr></table>`;
  const btcRows = mod.parseFarsideEtfTable(btcHtml, 'BTC').rows;
  assert.equal(btcRows.find((r)=>r.ticker==='MSBT').issuer, 'Morgan Stanley');
  assert.equal(btcRows.find((r)=>r.ticker==='MSBT').flowUsd, -2_500_000);
  assert.equal(rows.find((r)=>r.date==='2026-10-30' && r.isTotal).flowUsd, -155_700_000);
  assert.equal(rows.find((r)=>r.date==='2026-11-02' && r.ticker==='ETHA').flowUsd, null);
});

function btcSessionTable(rows) {
  const header = '<tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>Total</th></tr>';
  const body = rows
    .map(([date, ibit, fbtc, total]) => `<tr><td>${date}</td><td>${ibit}</td><td>${fbtc}</td><td>${total}</td></tr>`)
    .join('');
  return `<table>${header}${body}</table>`;
}

test('latest Farside session stays incomplete when an issuer cell is a dash, blank, or missing', () => {
  const dashed = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(btcSessionTable([
    ['01 Nov 2026', '1.0', '2.0', '3.0'],
    ['02 Nov 2026', '4.0', '-', '4.0'],
  ]), 'BTC').rows);
  assert.equal(dashed.date, '2026-11-02');
  assert.equal(dashed.complete, false);
  assert.deepEqual(dashed.missingTickers, ['FBTC']);

  const blank = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(btcSessionTable([
    ['01 Nov 2026', '1.0', '2.0', '3.0'],
    ['02 Nov 2026', '4.0', '', '4.0'],
  ]), 'BTC').rows);
  assert.equal(blank.complete, false);
  assert.deepEqual(blank.missingTickers, ['FBTC']);

  const missingCell = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(
    `<table><tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>Total</th></tr><tr><td>01 Nov 2026</td><td>1.0</td><td>2.0</td><td>3.0</td></tr><tr><td>02 Nov 2026</td><td>4.0</td></tr></table>`,
    'BTC',
  ).rows);
  assert.equal(missingCell.date, '2026-11-02');
  assert.equal(missingCell.complete, false);
  assert.equal(missingCell.totalReady, false);
  assert.deepEqual(missingCell.missingTickers, ['FBTC']);
  const omitted = mod.parseFarsideEtfTable(
    `<table><tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>Total</th></tr><tr><td>02 Nov 2026</td><td>4.0</td></tr></table>`,
    'BTC',
  ).rows;
  assert.equal(omitted.find((row) => row.ticker === 'FBTC').flowUsd, null);
  assert.equal(omitted.find((row) => row.isTotal).flowUsd, null);
});

test('a trailing all-dash row is not the session, and a started row does not fall back', () => {
  const placeholder = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(btcSessionTable([
    ['02 Nov 2026', '1.5', '0.0', '1.5'],
    ['03 Nov 2026', '-', '-', '0.0'],
  ]), 'BTC').rows);
  assert.equal(placeholder.date, '2026-11-02');
  assert.equal(placeholder.complete, true);
  assert.deepEqual(placeholder.missingTickers, []);

  const started = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(btcSessionTable([
    ['02 Nov 2026', '1.5', '0.0', '1.5'],
    ['03 Nov 2026', '4.0', '-', '4.0'],
  ]), 'BTC').rows);
  assert.equal(started.date, '2026-11-03');
  assert.equal(started.complete, false);
  assert.deepEqual(started.missingTickers, ['FBTC']);
});

test('older incomplete sessions stay visible when a newer session is already filled', () => {
  const rows = mod.parseFarsideEtfTable(btcSessionTable([
    ['19 Nov 2026', '1.0', '1.0', '2.0'],
    ['20 Nov 2026', '-', '1.0', '1.0'],
    ['23 Nov 2026', '0.0', '0.0', '0.0'],
    ['24 Nov 2026', '-', '-', '0.0'],
  ]), 'BTC').rows;
  const sessions = mod.assessEtfSessions(rows);
  assert.deepEqual(sessions.map((row) => [row.date, row.complete, row.missingTickers.join(',')]), [
    ['2026-11-19', true, ''],
    ['2026-11-20', false, 'IBIT'],
    ['2026-11-23', true, ''],
  ]);
  assert.equal(mod.assessLatestEtfSession(rows).date, '2026-11-23');
  assert.equal(mod.assessLatestEtfSession(rows).complete, true);
});

test('explicit zero fills an issuer cell, and a dash total does not', () => {
  const zeros = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(btcSessionTable([
    ['01 Nov 2026', '-', '1.0', '1.0'],
    ['02 Nov 2026', '0.0', '0', '0.0'],
  ]), 'BTC').rows);
  assert.equal(zeros.complete, true);
  assert.equal(zeros.totalReady, true);
  assert.deepEqual(zeros.missingTickers, []);

  const dashTotal = mod.assessLatestEtfSession(mod.parseFarsideEtfTable(btcSessionTable([
    ['02 Nov 2026', '1.0', '0.0', '-'],
  ]), 'BTC').rows);
  assert.equal(dashTotal.complete, false);
  assert.equal(dashTotal.totalReady, false);
  assert.deepEqual(dashTotal.missingTickers, []);
});

test('a committed override fills a missing EZET cell, keeps a real value and the total, and completes the session', () => {
  const logs = [];
  const original = console.log;
  console.log = (...args) => {
    const line = args.map(String).join(' ');
    if (line.startsWith('override used:')) logs.push(line);
    else original(...args);
  };
  try {
    const missing = mod.parseFarsideEtfTable(`<table><tr><th></th><th>ETHA</th><th>EZET</th><th>Total</th></tr><tr><td>02 Dec 2026</td><td>(10.0)</td><td>0.0</td><td>(10.0)</td></tr><tr><td>03 Dec 2026</td><td>(155.3)</td><td>-</td><td>(155.3)</td></tr></table>`, 'ETH');
    const ezet = missing.rows.find((row) => row.date === '2026-12-03' && row.ticker === 'EZET');
    const total = missing.rows.find((row) => row.date === '2026-12-03' && row.isTotal);
    assert.equal(ezet.flowUsd, 0);
    assert.equal(ezet.rawValue, '0');
    assert.equal(total.flowUsd, -155_300_000);
    const session = mod.assessLatestEtfSession(missing.rows);
    assert.equal(session.date, '2026-12-03');
    assert.equal(session.complete, true);
    assert.equal(session.totalReady, true);
    assert.deepEqual(session.missingTickers, []);
    const sessions = mod.assessEtfSessions(missing.rows);
    assert.equal(sessions.find((row) => row.date === '2026-12-03').complete, true);
    assert.equal(week.dayFill(missing.rows, '2026-12-03'), 'complete');
    assert.deepEqual(logs, ['override used: ETH ezet 2026-12-03 = 0']);

    const printed = mod.parseFarsideEtfTable(`<table><tr><th></th><th>ETHA</th><th>EZET</th><th>Total</th></tr><tr><td>03 Dec 2026</td><td>(155.3)</td><td>4.2</td><td>(151.1)</td></tr></table>`, 'ETH');
    assert.equal(printed.rows.find((row) => row.ticker === 'EZET').flowUsd, 4_200_000);
    assert.equal(printed.rows.find((row) => row.isTotal).flowUsd, -151_100_000);
    assert.equal(mod.assessLatestEtfSession(printed.rows).complete, true);
    assert.deepEqual(logs, ['override used: ETH ezet 2026-12-03 = 0']);
  } finally {
    console.log = original;
  }
});

test('overrides fill only a dash or blank on a printed day and recompute a missing total', () => {
  const logs = [];
  const rows = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>Total</th></tr><tr><td>02 Nov 2026</td><td>1.0</td><td></td><td>9.0</td></tr><tr><td>03 Nov 2026</td><td>2.0</td><td>-</td><td>-</td></tr><tr><td>04 Nov 2026</td><td>5.0</td><td>1.5</td><td>6.5</td></tr><tr><td>05 Nov 2026</td><td>-</td><td>-</td><td>0.0</td></tr><tr><td>06 Nov 2026</td><td>1.0</td><td>Pending</td><td>1.0</td></tr></table>`, 'BTC').rows;
  const overrides = {
    BTC: {
      '2026-11-02': { fbtc: 0 },
      '2026-11-03': { fbtc: 3 },
      '2026-11-04': { fbtc: 9 },
      '2026-11-05': { fbtc: 0 },
      '2026-11-06': { fbtc: 0 },
    },
    ETH: {},
  };
  mod.applyFarsideOverrides(rows, 'BTC', overrides, (line) => logs.push(line));
  assert.equal(rows.find((row) => row.date === '2026-11-02' && row.ticker === 'FBTC').flowUsd, 0);
  assert.equal(rows.find((row) => row.date === '2026-11-02' && row.isTotal).flowUsd, 1_000_000);
  assert.equal(rows.find((row) => row.date === '2026-11-03' && row.ticker === 'FBTC').flowUsd, 3_000_000);
  assert.equal(rows.find((row) => row.date === '2026-11-03' && row.isTotal).flowUsd, 5_000_000);
  assert.equal(rows.find((row) => row.date === '2026-11-04' && row.ticker === 'FBTC').flowUsd, 1_500_000);
  assert.equal(rows.find((row) => row.date === '2026-11-05' && row.ticker === 'FBTC').flowUsd, null);
  assert.equal(rows.find((row) => row.date === '2026-11-06' && row.ticker === 'FBTC').flowUsd, null);
  assert.deepEqual(logs, [
    'override used: BTC fbtc 2026-11-02 = 0',
    'override used: BTC fbtc 2026-11-03 = 3',
    'total recomputed: BTC 2026-11-02 = 1',
    'total recomputed: BTC 2026-11-03 = 5',
  ]);
  const sessions = mod.assessEtfSessions(rows);
  assert.equal(sessions.find((row) => row.date === '2026-11-02').complete, true);
  assert.equal(sessions.find((row) => row.date === '2026-11-03').complete, true);
  assert.equal(sessions.find((row) => row.date === '2026-11-06').complete, false);
  assert.equal(sessions.find((row) => row.date === '2026-11-05'), undefined);
});

test('ARKB and TBIT headers both parse as one 21Shares TBIT row', () => {
  const arkb = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>ARKB</th><th>Total</th></tr><tr><td>11 Dec 2026</td><td>1.0</td><td>(4.2)</td><td>(3.2)</td></tr></table>`, 'BTC').rows;
  const tbit = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>TBIT</th><th>Total</th></tr><tr><td>11 Dec 2026</td><td>1.0</td><td>0.0</td><td>1.0</td></tr></table>`, 'BTC').rows;
  const named = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>ARK 21Shares</th><th>21Shares</th><th>Total</th></tr><tr><td>11 Dec 2026</td><td>(4.2)</td><td>0.0</td><td>0.0</td></tr></table>`, 'BTC').rows;
  const fromArkb = arkb.find((row) => row.ticker === 'TBIT');
  const fromTbit = tbit.find((row) => row.ticker === 'TBIT');
  assert.equal(fromArkb.issuer, '21Shares');
  assert.equal(fromArkb.flowUsd, -4_200_000);
  assert.equal(fromTbit.issuer, '21Shares');
  assert.equal(fromTbit.flowUsd, 0);
  assert.equal(arkb.filter((row) => row.ticker === 'ARKB').length, 0);
  assert.equal(tbit.filter((row) => row.ticker === 'ARKB').length, 0);
  assert.equal(named.filter((row) => row.ticker === 'TBIT').length, 1);
  assert.equal(named.find((row) => row.ticker === 'TBIT').issuer, '21Shares');
  assert.equal(named.find((row) => row.ticker === 'TBIT').flowUsd, 0);
  assert.deepEqual(mod.assessLatestEtfSession(arkb).missingTickers, []);
  assert.deepEqual(mod.assessLatestEtfSession(tbit).missingTickers, []);

  const arkbOnly = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>ARKB</th><th>TBIT</th><th>Total</th></tr><tr><td>11 Dec 2026</td><td>(4.2)</td><td>-</td><td>(4.2)</td></tr></table>`, 'BTC').rows;
  assert.equal(arkbOnly.filter((row) => row.ticker === 'TBIT').length, 1);
  assert.equal(arkbOnly.find((row) => row.ticker === 'TBIT').flowUsd, -4_200_000);
  assert.deepEqual(mod.assessLatestEtfSession(arkbOnly).missingTickers, []);
});

test('the committed TBIT override fills a dash under an ARKB or TBIT header and leaves a printed value', () => {
  const logs = [];
  const arkbHeader = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>ARKB</th><th>Total</th></tr><tr><td>12 Dec 2026</td><td>1.0</td><td>2.0</td><td>3.0</td></tr><tr><td>14 Dec 2026</td><td>10.0</td><td>-</td><td>5.8</td></tr><tr><td>15 Dec 2026</td><td>0.0</td><td>-</td><td>0.0</td></tr></table>`, 'BTC');
  const dec14 = arkbHeader.rows.find((row) => row.date === '2026-12-14' && row.ticker === 'TBIT');
  const dec15 = arkbHeader.rows.find((row) => row.date === '2026-12-15' && row.ticker === 'TBIT');
  const dec12 = arkbHeader.rows.find((row) => row.date === '2026-12-12' && row.ticker === 'TBIT');
  assert.equal(dec14.issuer, '21Shares');
  assert.equal(dec14.flowUsd, -4_200_000);
  assert.equal(dec15.flowUsd, 0);
  assert.equal(dec15.issuer, '21Shares');
  assert.equal(dec12.flowUsd, 2_000_000);
  assert.equal(arkbHeader.rows.find((row) => row.date === '2026-12-14' && row.isTotal).flowUsd, 5_800_000);
  assert.equal(mod.assessEtfSessions(arkbHeader.rows).find((row) => row.date === '2026-12-14').complete, true);
  assert.equal(mod.assessEtfSessions(arkbHeader.rows).find((row) => row.date === '2026-12-15').complete, true);

  const tbitHeader = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>TBIT</th><th>Total</th></tr><tr><td>14 Dec 2026</td><td>10.0</td><td>-</td><td>-</td></tr><tr><td>15 Dec 2026</td><td>1.0</td><td>3.0</td><td>4.0</td></tr></table>`, 'BTC');
  assert.equal(tbitHeader.rows.find((row) => row.date === '2026-12-14' && row.ticker === 'TBIT').flowUsd, -4_200_000);
  assert.equal(tbitHeader.rows.find((row) => row.date === '2026-12-14' && row.isTotal).flowUsd, 5_800_000);
  assert.equal(tbitHeader.rows.find((row) => row.date === '2026-12-15' && row.ticker === 'TBIT').flowUsd, 3_000_000);

  const rows = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>TBIT</th><th>Total</th></tr><tr><td>16 Nov 2026</td><td>1.0</td><td>-</td><td>1.0</td></tr></table>`, 'BTC').rows;
  mod.applyFarsideOverrides(rows, 'BTC', { BTC: { '2026-11-16': { arkb: -4.2 } }, ETH: {} }, (line) => logs.push(line));
  assert.equal(rows.find((row) => row.ticker === 'TBIT').flowUsd, -4_200_000);
  assert.equal(rows.find((row) => row.isTotal).flowUsd, -3_200_000);
  assert.deepEqual(logs, [
    'override used: BTC tbit 2026-11-16 = -4.2',
    'total recomputed: BTC 2026-11-16 = -3.2',
  ]);
});

test('an override fill recomputes a printed Farside total from the fund values', () => {
  const logs = [];
  const original = console.log;
  console.log = (...args) => {
    const line = args.map(String).join(' ');
    if (line.startsWith('override used:') || line.startsWith('total recomputed:')) logs.push(line);
    else original(...args);
  };
  try {
    const btc = mod.parseFarsideEtfTable(`<table><tr><th>Date</th><th>IBIT</th><th>ARKB</th><th>Total</th></tr><tr><td>14 Dec 2026</td><td>(288.9)</td><td>-</td><td>(289.0)</td></tr></table>`, 'BTC').rows;
    assert.equal(btc.find((row) => row.ticker === 'TBIT').flowUsd, -4_200_000);
    assert.equal(btc.find((row) => row.ticker === 'TBIT').source, 'override');
    assert.equal(btc.find((row) => row.isTotal).flowUsd, -293_100_000);
    assert.equal(logs.at(-1), 'total recomputed: BTC 2026-12-14 = -293.1');
  } finally {
    console.log = original;
  }

  const ethLogs = [];
  const eth = mod.parseFarsideEtfTable(`<table><tr><th></th><th>ETHA</th><th>EZET</th><th>Total</th></tr><tr><td>14 Dec 2026</td><td>(10.0)</td><td>1.5</td><td>(8.5)</td></tr><tr><td>16 Dec 2026</td><td>(10.0)</td><td>-</td><td>(10.0)</td></tr></table>`, 'ETH').rows;
  mod.applyFarsideOverrides(eth, 'ETH', { ETH: { '2026-12-16': { ezet: -1.2 } }, BTC: {} }, (line) => ethLogs.push(line));
  assert.equal(eth.find((row) => row.date === '2026-12-16' && row.ticker === 'EZET').flowUsd, -1_200_000);
  assert.equal(eth.find((row) => row.date === '2026-12-16' && row.ticker === 'EZET').source, 'override');
  assert.equal(eth.find((row) => row.date === '2026-12-16' && row.isTotal).flowUsd, -11_200_000);
  assert.equal(eth.find((row) => row.date === '2026-12-14' && row.ticker === 'EZET').flowUsd, 1_500_000);
  assert.equal(eth.find((row) => row.date === '2026-12-14' && row.isTotal).flowUsd, -8_500_000);
  assert.equal(ethLogs.at(-1), 'total recomputed: ETH 2026-12-16 = -11.2');
});

test('Farside parser falls back across tables and rejects invalid HTML without fake rows', () => {
  const invalid = mod.parseFarsideEtfTable('<main><h1>No data today</h1></main>', 'BTC');
  assert.equal(invalid.rows.length, 0);
  assert.match(invalid.warnings.join(' '), /ETF table not found/);
});

test('Farside fetch returns source_error state for invalid source output', async () => {
  const result = await mod.fetchBtcEtfFlows();
  assert.equal(result.ok, false);
  assert.equal(result.status, 'source_error');
  assert.match(result.message, /No BTC ETF flow values parsed|ETF table|Farside/);
});
