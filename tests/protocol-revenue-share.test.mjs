import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { decideLatestPeriodShare } from "../scripts/x-share-card-gate.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("new share workflows are dispatch-only and keep dry-run default", async () => {
  const files = [
    "../.github/workflows/x-protocol-revenue-weekly.yml",
    "../.github/workflows/x-protocol-revenue-monthly.yml",
    "../.github/workflows/x-protocol-revenue-yearly.yml",
    "../.github/workflows/x-chain-revenue-yearly.yml",
    "../.github/workflows/x-chain-stablecoin-supply-yearly.yml",
    "../.github/workflows/x-btc-eth-etf-yearly.yml",
  ];
  for (const path of files) {
    const source = await read(path);
    assert.match(source, /workflow_dispatch:/, path);
    assert.doesNotMatch(source, /^\s*schedule:/m, path);
    assert.match(source, /default: true/, path);
  }
});

test("latest period gate skips already posted and older periods", () => {
  const posts = [{ date: "2026-12-07", mode: "live" }];
  const skipped = decideLatestPeriodShare({
    assessment: { start: "2026-12-07", complete: true },
    expectedStart: "2026-12-07",
    dryRun: false,
    posts,
    label: "week",
  });
  assert.equal(skipped.proceed, false);
  const older = decideLatestPeriodShare({
    assessment: { start: "2026-11-30", complete: true },
    expectedStart: "2026-11-30",
    dryRun: false,
    posts,
    label: "week",
  });
  assert.equal(older.proceed, false);
  const next = decideLatestPeriodShare({
    assessment: { start: "2026-12-14", complete: true },
    expectedStart: "2026-12-14",
    dryRun: false,
    posts,
    label: "week",
  });
  assert.equal(next.proceed, true);
});

test("protocol revenue display aliases and issuer strip stay on the approved card", async () => {
  const card = await read("../components/share/ProtocolRevenueCard.tsx");
  assert.match(card, /STABLECOIN ISSUERS|Stablecoin Issuers · Reserve Yield \(Unranked\)/);
  assert.match(card, /#d5dbe4/);
  assert.match(card, /#bfc7d4/);
  assert.doesNotMatch(card, /DEMO/);
  const data = await read("../lib/onchain/protocolRevenue.ts");
  assert.match(data, /pump\.fun/);
  assert.match(data, /World Liberty/);
  assert.match(data, /Aerodrome/);
  assert.match(data, /Hyperliquid/);
});
