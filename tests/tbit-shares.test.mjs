import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const root = fileURL(new URL("..", import.meta.url));

function fileURL(url) {
  return url.pathname;
}

function transpile(source) {
  return ts
    .transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    })
    .outputText.replace(/from\s+['"]\.\/http['"]/g, "from './http.mjs'")
    .replace(/from\s+['"]\.\/tbit['"]/g, "from './tbit.mjs'")
    .replace(/from\s+['"]\.\.\/btcEthEtfWeek['"]/g, "from './btcEthEtfWeek.mjs'");
}

async function loadModules(fetchTextSource) {
  const dir = await mkdtemp(join(tmpdir(), "tbit-test-"));
  const copies = [
    ["lib/onchain/sources/tbit.ts", "tbit.mjs"],
    ["lib/onchain/sources/farside.ts", "farside.mjs"],
    ["lib/onchain/btcEthEtfWeek.ts", "btcEthEtfWeek.mjs"],
  ];
  for (const [rel, out] of copies) {
    const source = await readFile(join(root, rel), "utf8");
    await writeFile(join(dir, out), transpile(source));
  }
  await writeFile(
    join(dir, "http.mjs"),
    fetchTextSource || "export async function fetchText() { throw new Error('fetch not stubbed'); }\n",
  );
  const [tbit, farside] = await Promise.all([
    import(pathToFileURL(join(dir, "tbit.mjs")).href),
    import(pathToFileURL(join(dir, "farside.mjs")).href),
  ]);
  return { tbit, farside };
}

const pageHtml = `
<div data-element="ki3-nav-per-unit" class="product-document-info">
  <div class="text-all-caps sans-body-copy-2a">Nav per unit</div>
  <div class="flex-horizontal"><div class="sans-body-copy-2b">$</div><div class="sans-body-copy-2b">14.50</div></div>
</div>
<div data-element="nav-aum"><div class="text-emphasis">$</div><div class="text-emphasis">1,185,606,502.88</div><div>AUM</div></div>
<div>Value as of December 16, 2026</div>
<div data-element="ki4-shares-outstanding"><div>SHARES OUTSTANDING</div><div class="sans-body-copy-2b">81770000</div></div>
`;

const overridesDir = await mkdtemp(join(tmpdir(), "tbit-overrides-"));
process.env.FARSIDE_OVERRIDES_FILE = join(overridesDir, "farside-overrides.json");
// Only the 2026-12-14 override the override test needs; real data/farside-overrides.json is not read.
await writeFile(process.env.FARSIDE_OVERRIDES_FILE, `${JSON.stringify({ BTC: { "2026-12-14": { tbit: -4.2 } } })}\n`);

const { tbit, farside } = await loadModules();

test("the seeded TBIT book matches the issuer figures and a flat day is 0.0", async () => {
  const seed = JSON.parse(await readFile(join(root, "data/tbit-shares.json"), "utf8"));
  assert.equal(seed["2026-12-15"].shares, 81770000);
  assert.equal(seed["2026-12-15"].nav, undefined);
  assert.equal(seed["2026-12-16"].shares, 81770000);
  assert.equal(seed["2026-12-16"].nav, 14.5);
  assert.equal(seed["2026-12-16"].aum, 1185606502.88);
  assert.equal(tbit.tbitFlowMillions(seed, "2026-12-16"), 0);
  assert.equal(tbit.previousNyseSession("2026-12-16"), "2026-12-15");
});

test("the issuer page parser reads shares, NAV, AUM, and the as-of date", () => {
  const parsed = tbit.parseTbitPage(pageHtml);
  assert.deepEqual(parsed, {
    date: "2026-12-16",
    shares: 81770000,
    nav: 14.5,
    aum: 1185606502.88,
  });
  const plain = tbit.parseTbitPage("Value as of December 16, 2026 SHARES OUTSTANDING|81770000 NAV per unit $14.50");
  assert.equal(plain.date, "2026-12-16");
  assert.equal(plain.shares, 81770000);
  assert.equal(plain.nav, 14.5);
  assert.equal(plain.aum, null);
  assert.equal(tbit.parseTbitPage("<html>no figures</html>"), null);
  assert.equal(tbit.parseTbitPage("Value as of December 16, 2026 SHARES OUTSTANDING|14.5"), null);
});

test("flow is the share change times NAV, rounded to 0.1, and only when both sessions exist", () => {
  const prev = { shares: 81770000 };
  assert.equal(
    tbit.tbitFlowMillions(
      { "2026-12-15": prev, "2026-12-16": { shares: 81780000, nav: 14.5 } },
      "2026-12-16",
    ),
    0.1,
  );
  assert.equal(
    tbit.tbitFlowMillions(
      { "2026-12-15": prev, "2026-12-16": { shares: 81760000, nav: 14.5 } },
      "2026-12-16",
    ),
    -0.1,
  );
  assert.equal(
    tbit.tbitFlowMillions(
      { "2026-12-15": prev, "2026-12-16": { shares: 81480345, nav: 14.5 } },
      "2026-12-16",
    ),
    -4.2,
  );
  assert.equal(tbit.tbitFlowMillions({ "2026-12-16": { shares: 81770000, nav: 14.5 } }, "2026-12-16"), null);
  assert.equal(
    tbit.tbitFlowMillions(
      { "2026-12-15": prev, "2026-12-16": { shares: 81770000 } },
      "2026-12-16",
    ),
    null,
  );
  assert.equal(tbit.previousNyseSession("2026-12-14"), "2026-12-11");
  assert.equal(tbit.previousNyseSession("2026-11-27"), "2026-11-25");
  assert.equal(tbit.previousNyseSession("2026-12-28"), "2026-12-24");
});

test("a blank TBIT cell is filled only for the page as-of date, then the total is recomputed", () => {
  const html = `<table><tr><th>Date</th><th>IBIT</th><th>ARKB</th><th>Total</th></tr><tr><td>16 Dec 2026</td><td>(288.9)</td><td>-</td><td>(289.0)</td></tr><tr><td>15 Dec 2026</td><td>1.0</td><td>2.0</td><td>3.0</td></tr></table>`;
  const rows = farside.parseFarsideEtfTable(html, "BTC").rows;
  const logs = [];
  const book = {
    "2026-12-15": { shares: 81770000 },
    "2026-12-16": { shares: 81480345, nav: 14.5, aum: 1185606502.88 },
  };
  farside.applyTbitFallback(rows, book, "2026-12-17", (line) => logs.push(line));
  assert.equal(rows.find((row) => row.date === "2026-12-16" && row.ticker === "TBIT").flowUsd, null);
  assert.equal(logs.length, 0);

  farside.applyTbitFallback(rows, { "2026-12-16": book["2026-12-16"] }, "2026-12-16", (line) => logs.push(line));
  assert.equal(rows.find((row) => row.date === "2026-12-16" && row.ticker === "TBIT").flowUsd, null);
  assert.match(logs.join(" "), /tbit fallback waiting/);

  logs.length = 0;
  farside.applyTbitFallback(rows, book, "2026-12-16", (line) => logs.push(line));
  const tbitRow = rows.find((row) => row.date === "2026-12-16" && row.ticker === "TBIT");
  assert.equal(tbitRow.flowUsd, -4_200_000);
  assert.equal(tbitRow.source, "21shares");
  assert.equal(rows.find((row) => row.date === "2026-12-16" && row.isTotal).flowUsd, -293_100_000);
  assert.match(logs.join("\n"), /tbit fallback: BTC tbit 2026-12-16 = -4.2 source=21shares/);
  assert.match(logs.join("\n"), /total recomputed: BTC 2026-12-16 = -293.1/);
  assert.equal(rows.find((row) => row.date === "2026-12-15" && row.ticker === "TBIT").flowUsd, 2_000_000);
  assert.equal(rows.find((row) => row.date === "2026-12-15" && row.ticker === "TBIT").source, undefined);
});

test("a Farside value or a manual override wins over the share-count fallback", () => {
  const printed = farside.parseFarsideEtfTable(
    `<table><tr><th>Date</th><th>IBIT</th><th>TBIT</th><th>Total</th></tr><tr><td>16 Dec 2026</td><td>1.0</td><td>2.0</td><td>3.0</td></tr></table>`,
    "BTC",
  ).rows;
  const book = {
    "2026-12-15": { shares: 81770000 },
    "2026-12-16": { shares: 81480345, nav: 14.5 },
  };
  farside.applyTbitFallback(printed, book, "2026-12-16");
  assert.equal(printed.find((row) => row.ticker === "TBIT").flowUsd, 2_000_000);
  assert.equal(printed.find((row) => row.ticker === "TBIT").source, undefined);
  assert.equal(printed.find((row) => row.isTotal).flowUsd, 3_000_000);

  const overridden = farside.parseFarsideEtfTable(
    `<table><tr><th>Date</th><th>IBIT</th><th>ARKB</th><th>Total</th></tr><tr><td>14 Dec 2026</td><td>(288.9)</td><td>-</td><td>(289.0)</td></tr></table>`,
    "BTC",
  ).rows;
  farside.applyTbitFallback(
    overridden,
    { "2026-12-11": { shares: 1 }, "2026-12-14": { shares: 81480345, nav: 14.5 } },
    "2026-12-14",
  );
  assert.equal(overridden.find((row) => row.ticker === "TBIT").source, "override");
  assert.equal(overridden.find((row) => row.ticker === "TBIT").flowUsd, -4_200_000);
  assert.equal(overridden.find((row) => row.isTotal).flowUsd, -293_100_000);
});

test("a failed or unreadable issuer page does not change the snapshot or the Farside cells", async () => {
  const before = await readFile(join(root, "data/tbit-shares.json"), "utf8");
  const dir = await mkdtemp(join(tmpdir(), "tbit-file-"));
  const file = join(dir, "tbit-shares.json");
  await writeFile(file, before);
  const logs = [];
  const failed = await tbit.refreshTbitSnapshot(async () => {
    throw new Error("403");
  }, file, (line) => logs.push(line));
  assert.equal(failed.pageAsOf, null);
  assert.equal(await readFile(file, "utf8"), before);
  assert.match(logs.join(" "), /tbit page unavailable: 403/);

  logs.length = 0;
  const unreadable = await tbit.refreshTbitSnapshot(async () => "<html>down</html>", file, (line) => logs.push(line));
  assert.equal(unreadable.pageAsOf, null);
  assert.equal(await readFile(file, "utf8"), before);
  assert.match(logs.join(" "), /tbit page parse failed/);
  assert.equal(await readFile(join(root, "data/tbit-shares.json"), "utf8"), before);

  const same = await tbit.refreshTbitSnapshot(async () => pageHtml, file, (line) => logs.push(line));
  assert.equal(same.pageAsOf, "2026-12-16");
  assert.equal(await readFile(file, "utf8"), before);
  assert.match(logs.join(" "), /unchanged/);

  const freshFile = join(dir, "fresh.json");
  await writeFile(freshFile, `${JSON.stringify({ "2026-12-15": { shares: 81770000 } }, null, 2)}\n`);
  logs.length = 0;
  const recorded = await tbit.refreshTbitSnapshot(async () => pageHtml, freshFile, (line) => logs.push(line));
  assert.equal(recorded.pageAsOf, "2026-12-16");
  const first = JSON.parse(await readFile(freshFile, "utf8"));
  assert.equal(first["2026-12-16"].shares, 81770000);
  assert.equal(first["2026-12-16"].nav, 14.5);
  assert.equal(first["2026-12-16"].aum, 1185606502.88);
  assert.equal(first["2026-12-15"].shares, 81770000);
  assert.ok(first["2026-12-16"].fetchedAt);
  assert.match(logs.join(" "), /tbit snapshot recorded 2026-12-16/);
  logs.length = 0;
  const again = await tbit.refreshTbitSnapshot(async () => pageHtml, freshFile, (line) => logs.push(line));
  assert.equal(again.pageAsOf, "2026-12-16");
  assert.equal(await readFile(freshFile, "utf8"), `${JSON.stringify(first, null, 2)}\n`);
  assert.match(logs.join(" "), /unchanged/);
  assert.equal(await readFile(join(root, "data/tbit-shares.json"), "utf8"), before);
});

test("fetching flows fills TBIT from the page and leaves the cell blank when the page fails", async () => {
  const before = await readFile(join(root, "data/tbit-shares.json"), "utf8");
  const dir = await mkdtemp(join(tmpdir(), "tbit-fetch-"));
  const file = join(dir, "shares.json");
  await writeFile(file, `${JSON.stringify({ "2026-12-15": { shares: 81770000 } }, null, 2)}\n`);
  const farsideHtml = `<table><tr><th>Date</th><th>IBIT</th><th>ARKB</th><th>Total</th></tr><tr><td>16 Dec 2026</td><td>5.0</td><td>-</td><td>5.0</td></tr></table>`;
  const previous = process.env.TBIT_SHARES_FILE;
  process.env.TBIT_SHARES_FILE = file;
  try {
    const ok = await loadModules(`
      export async function fetchText(url) {
        const target = String(url);
        if (target.includes("21shares.com")) return ${JSON.stringify(pageHtml)};
        if (target.includes("farside.co.uk")) return ${JSON.stringify(farsideHtml)};
        throw new Error("unexpected " + target);
      }
    `);
    const filled = await ok.farside.fetchEtfFlows("BTC");
    assert.equal(filled.ok, true);
    const row = filled.data.rows.find((item) => item.date === "2026-12-16" && item.ticker === "TBIT");
    assert.equal(row.flowUsd, 0);
    assert.equal(row.source, "21shares");
    assert.equal(filled.data.rows.find((item) => item.date === "2026-12-16" && item.isTotal).flowUsd, 5_000_000);
    const saved = JSON.parse(await readFile(file, "utf8"));
    assert.equal(saved["2026-12-16"].nav, 14.5);
    assert.equal(saved["2026-12-16"].shares, 81770000);

    const down = await loadModules(`
      export async function fetchText(url) {
        const target = String(url);
        if (target.includes("21shares.com")) throw new Error("network down");
        if (target.includes("farside.co.uk")) return ${JSON.stringify(farsideHtml)};
        throw new Error("unexpected " + target);
      }
    `);
    const waited = await down.farside.fetchEtfFlows("BTC");
    assert.equal(waited.ok, true);
    const blank = waited.data.rows.find((item) => item.date === "2026-12-16" && item.ticker === "TBIT");
    assert.equal(blank.flowUsd, null);
    assert.equal(blank.source, undefined);
    assert.equal(waited.data.rows.find((item) => item.isTotal).flowUsd, 5_000_000);
  } finally {
    if (previous === undefined) delete process.env.TBIT_SHARES_FILE;
    else process.env.TBIT_SHARES_FILE = previous;
  }
  assert.equal(await readFile(join(root, "data/tbit-shares.json"), "utf8"), before);
});
