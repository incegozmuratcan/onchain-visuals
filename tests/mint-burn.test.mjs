import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { importTs } from "./load-ts.mjs";
import { renderCardHtml, renderDailyCardHtml, APPROVED_CARD_CSS, DAILY_CARD_CSS } from "../lib/mint-burn/card.mjs";
import { DEFILLAMA_LOGOS, FIXED_LOGOS, planMintBurnLogos } from "../lib/mint-burn/logos.mjs";
import { readSecrets, redactUrl, scanAll, scanDailyChain, scanEthereumUsdt, scanJobNames, scanPolygonUsdc, scanSolana, scanTronUsdt, setEtherscanPace } from "../lib/mint-burn/sources.mjs";
import {
  ARBITRUM_USDT0_SAFE,
  SOLANA_USDT_AUTHORITY,
  SOLANA_USDT_TOKEN_ACCOUNT,
  DAILY_CHAINS,
  DAILY_START_HOUR,
  DAILY_START_MINUTE,
  INSTANT_CHAINS,
  QUIET_MS,
  THRESHOLDS_USD,
  TOKEN_CONTRACTS,
  TOPICS,
  TREASURIES,
  TREASURY_MINTERS,
  acceptsEvent,
  buildCaption,
  buildDailyCaption,
  decideDaily,
  emptyState,
  exampleAlerts,
  formatFooterDate,
  formatHeroAmount,
  formatSignedHero,
  formatTxTime,
  heroFontSize,
  ingestEvents,
  markAlert,
  markDaily,
  parseEvmLog,
  parseHeliusTransaction,
  parseTronEvent,
  readyAlerts,
  settleDailyScan,
  shortenHash,
  spellUsd,
  summarizeDay,
  utcDayBounds,
} from "../lib/mint-burn/rules.mjs";

const handles = await importTs("../lib/share/chain-x-handles.ts");

function padAddress(address) {
  return `0x${address.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
}

function padAmount(usd) {
  return `0x${(BigInt(Math.round(usd * 1e6))).toString(16).padStart(64, "0")}`;
}

function evmLog(chain, token, topic, topics, usd, tx = "0xabc") {
  return {
    address: TOKEN_CONTRACTS[chain][token],
    topics: [topic, ...topics],
    data: padAmount(usd),
    timeStamp: "0x655f0e00",
    transactionHash: tx,
  };
}

test("thresholds match the approved table and skip Polygon USDT", () => {
  assert.equal(THRESHOLDS_USD.ethereum.USDC, 100_000_000);
  assert.equal(THRESHOLDS_USD.ethereum.USDT, 250_000_000);
  assert.equal(THRESHOLDS_USD.tron.USDT, 250_000_000);
  assert.equal(THRESHOLDS_USD.solana.USDC, 250_000_000);
  assert.equal(THRESHOLDS_USD.polygon.USDC, 10_000_000);
  assert.equal(THRESHOLDS_USD.polygon.USDT, undefined);
  assert.equal(THRESHOLDS_USD.arbitrum.USDC, 10_000_000);
  assert.equal(THRESHOLDS_USD.arbitrum.USDT0, 10_000_000);
  assert.deepEqual([...INSTANT_CHAINS], []);
  const smallArb = {
    chain: "arbitrum", token: "USDC", kind: "mint", amountUsd: 2_000_000, txHash: "0xsmall",
    minter: TREASURY_MINTERS.arbitrum, to: TREASURIES.arbitrum, timestampMs: 1,
  };
  assert.equal(acceptsEvent(smallArb).reason, "below-threshold");
  assert.equal(acceptsEvent(smallArb, { threshold: false }).ok, true);
  const held = ingestEvents(emptyState(), [{ ...smallArb, amountUsd: 10_000_000, txHash: "0xbig" }]);
  assert.equal(readyAlerts(held, 2, "live").length, 0);
  const below = acceptsEvent({
    chain: "ethereum", token: "USDC", kind: "mint", amountUsd: 99_999_999,
    txHash: "0x1", minter: TREASURY_MINTERS.ethereum, to: TREASURIES.ethereum,
  });
  assert.equal(below.reason, "below-threshold");
  const at = acceptsEvent({
    chain: "ethereum", token: "USDC", kind: "mint", amountUsd: 100_000_000,
    txHash: "0x1", minter: TREASURY_MINTERS.ethereum, to: TREASURIES.ethereum,
  });
  assert.equal(at.ok, true);
  const polygon = acceptsEvent({
    chain: "polygon", token: "USDT", kind: "mint", amountUsd: 1_000_000_000, txHash: "0x2",
  });
  assert.equal(polygon.reason, "polygon-usdt");
  for (const [chain, tokens] of Object.entries(THRESHOLDS_USD)) {
    for (const [token, threshold] of Object.entries(tokens)) {
      const event = {
        chain, token, kind: "burn", amountUsd: threshold, txHash: "0xburn",
        burner: token === "USDC" ? TREASURIES[chain] : token === "USDT0" ? ARBITRUM_USDT0_SAFE : chain === "solana" && token === "USDT" ? SOLANA_USDT_AUTHORITY : null,
        minter: token === "USDC" ? TREASURY_MINTERS[chain] : token === "USDT0" ? ARBITRUM_USDT0_SAFE : chain === "solana" && token === "USDT" ? SOLANA_USDT_AUTHORITY : null,
        to: chain === "solana" && token === "USDT" ? SOLANA_USDT_AUTHORITY : undefined,
      };
      assert.equal(acceptsEvent(event).ok, true, `${chain} ${token} burn`);
      assert.equal(acceptsEvent({ ...event, amountUsd: threshold - 1 }).ok, false);
    }
  }
});

test("bridge minters and messengers are excluded on every watched chain", () => {
  const bridges = {
    ethereum: [
      "0xfd78ee919681417d192449715b2594ab58f5d002",
      "0x28b5a0e9c621a5badaa536219b3a228c8168cf5d",
      "0xc4922d64a24675e16e1586e3e3aa56c06fabe907",
      "0xbd3fa81b58ba92a82136038b25adec7066af3155",
      "0x2222222d7164433c4c09b0b0d809a9b52c04c205",
    ],
    polygon: [
      "0xfd78EE919681417d192449715b2594ab58f5D002",
      "0x10f7835F827D6Cf035115E10c50A853d7FB2D2EC",
      "0x9daF8c91AEFAE50b9c0E69629D3F6Ca40cA3B3FE",
      "0x2222222d7164433c4C09B0b0D809a9b52C04C205",
    ],
  };
  for (const [chain, addresses] of Object.entries(bridges)) {
    for (const minter of addresses) {
      const log = evmLog(chain, "USDC", TOPICS.mint, [padAddress(minter), padAddress(TREASURIES[chain])], 500_000_000, `0x${minter.slice(2, 8)}`);
      const event = parseEvmLog(chain, "USDC", log);
      assert.equal(acceptsEvent(event).reason, "bridge", minter);
    }
  }
  const treasuryMint = parseEvmLog("polygon", "USDC", evmLog(
    "polygon", "USDC", TOPICS.mint,
    [padAddress(TREASURY_MINTERS.polygon), padAddress(TREASURIES.polygon)],
    10_000_000,
    "0xpoly",
  ));
  assert.equal(acceptsEvent(treasuryMint).ok, true);
  const oftMint = {
    chain: "arbitrum", token: "USDT0", kind: "mint", amountUsd: 10_000_000, txHash: "0xoft",
    minter: ARBITRUM_USDT0_SAFE,
    accounts: ["0x14e4a1b13bf7f943c8ff7c51fb60fa964a298d92"],
  };
  assert.equal(acceptsEvent(oftMint).reason, "bridge");
  assert.equal(acceptsEvent({ ...oftMint, txHash: "0xsafe", accounts: [] }).ok, true);
  const elsewhere = parseEvmLog("ethereum", "USDC", evmLog(
    "ethereum", "USDC", TOPICS.mint,
    [padAddress(TREASURY_MINTERS.ethereum), padAddress("0x1111111111111111111111111111111111111111")],
    100_000_000,
  ));
  assert.equal(acceptsEvent(elsewhere).reason, "not-treasury");
  const transferMint = parseEvmLog("ethereum", "USDC", {
    address: TOKEN_CONTRACTS.ethereum.USDC,
    topics: [TOPICS.transfer, padAddress("0x0000000000000000000000000000000000000000"), padAddress(TREASURIES.ethereum)],
    data: padAmount(100_000_000),
    timeStamp: "0x655f0e00",
    transactionHash: "0xtransfer",
  }, TREASURY_MINTERS.ethereum);
  assert.equal(acceptsEvent(transferMint).ok, true);
});

test("Ethereum USDT uses Issue and Redeem, and Tron uses the treasury contract", () => {
  const issue = parseEvmLog("ethereum", "USDT", {
    address: TOKEN_CONTRACTS.ethereum.USDT,
    topics: [TOPICS.issue],
    data: padAmount(250_000_000),
    timeStamp: "0x655f0e00",
    transactionHash: "0xissue",
  });
  assert.equal(issue.kind, "mint");
  assert.equal(acceptsEvent(issue).ok, true);
  const redeem = parseEvmLog("ethereum", "USDT", {
    address: TOKEN_CONTRACTS.ethereum.USDT,
    topics: [TOPICS.redeem],
    data: padAmount(249_999_999),
    timeStamp: "0x655f0e00",
    transactionHash: "0xredeem",
  });
  assert.equal(redeem.kind, "burn");
  assert.equal(acceptsEvent(redeem).reason, "below-threshold");
  const tron = parseTronEvent({
    event_name: "Issue",
    contract_address: TOKEN_CONTRACTS.tron.USDT,
    transaction_id: "tronhash",
    block_timestamp: 1_700_000_000_000,
    result: { amount: "250000000000000" },
  });
  assert.equal(tron.amountUsd, 250_000_000);
  assert.equal(acceptsEvent(tron).ok, true);
  const otherCaller = parseTronEvent({
    event_name: "Redeem",
    contract_address: TOKEN_CONTRACTS.tron.USDT,
    transaction_id: "other",
    block_timestamp: 1_700_000_000_000,
    result: { amount: "250000000000000", owner: "TNotTheTreasuryxxxxxxxxxxxxxxxxx" },
  });
  assert.equal(otherCaller, null);
});

test("Solana treasury mints group, and CCTP program ids are excluded", () => {
  const mint = parseHeliusTransaction({
    signature: "sigmint",
    timestamp: 1_700_000_000,
    feePayer: TREASURY_MINTERS.solana,
    accountData: [{ account: TREASURY_MINTERS.solana }],
    tokenTransfers: [{
      mint: TOKEN_CONTRACTS.solana.USDC,
      fromUserAccount: "",
      toUserAccount: TREASURIES.solana,
      toTokenAccount: "3emsAVdmGKERbHjmGfQ6oZ1e35dkf5iYcS6U4CPKFVaa",
      tokenAmount: 250_000_000,
    }],
  }, "mint");
  assert.equal(acceptsEvent(mint).ok, true);
  const bridged = parseHeliusTransaction({
    signature: "sigbridge",
    timestamp: 1_700_000_000,
    accountData: [{ account: TREASURY_MINTERS.solana }, { account: "CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe" }],
    instructions: [{ programId: "CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe" }],
    tokenTransfers: [{
      mint: TOKEN_CONTRACTS.solana.USDC,
      fromUserAccount: "",
      toUserAccount: TREASURIES.solana,
      tokenAmount: 250_000_000,
    }],
  }, "mint");
  assert.equal(bridged, null);
  const v1 = parseHeliusTransaction({
    signature: "sigv1",
    timestamp: 1_700_000_000,
    accountData: [{ account: "CCTPiPYPc6AsJuwueEnWgSgucamXDZwBd53dQ11YiKX3" }, { account: TREASURIES.solana }],
    tokenTransfers: [{
      mint: TOKEN_CONTRACTS.solana.USDC,
      fromUserAccount: TREASURIES.solana,
      toUserAccount: "",
      tokenAmount: 250_000_000,
    }],
  }, "burn");
  assert.equal(v1, null);
  const usdtMint = parseHeliusTransaction({
    signature: "usdtmint",
    timestamp: 1_700_000_000,
    feePayer: SOLANA_USDT_AUTHORITY,
    accountData: [{ account: SOLANA_USDT_AUTHORITY }],
    tokenTransfers: [{
      mint: TOKEN_CONTRACTS.solana.USDT,
      fromUserAccount: "",
      toUserAccount: SOLANA_USDT_AUTHORITY,
      toTokenAccount: SOLANA_USDT_TOKEN_ACCOUNT,
      tokenAmount: 250_000_000,
    }],
  }, "mint", "USDT");
  assert.equal(acceptsEvent(usdtMint).ok, true);
  const usdtTransfer = parseHeliusTransaction({
    signature: "usdtmove",
    timestamp: 1_700_000_000,
    feePayer: SOLANA_USDT_AUTHORITY,
    accountData: [{ account: SOLANA_USDT_AUTHORITY }],
    tokenTransfers: [{
      mint: TOKEN_CONTRACTS.solana.USDT,
      fromUserAccount: "SomeOtherWallet11111111111111111111111111111",
      toUserAccount: SOLANA_USDT_AUTHORITY,
      tokenAmount: 250_000_000,
    }],
  }, "mint", "USDT");
  assert.equal(usdtTransfer, null);
});

test("Solana and Tron wait 5 minutes and then post one group; Ethereum posts per tx", () => {
  const legacy = { chains: new Set(["ethereum", "solana", "tron", "polygon"]) };
  const open = (state, now, mode) => readyAlerts(state, now, mode, legacy);
  const start = Date.parse("2026-11-23T19:00:00Z");
  const solana = (minute, hash) => ({
    chain: "solana", token: "USDC", kind: "mint", amountUsd: 250_000_000,
    txHash: hash, timestampMs: start + minute * 60_000,
    minter: TREASURY_MINTERS.solana, to: TREASURIES.solana, accounts: [],
  });
  const tron = (minute, hash, amount) => ({
    chain: "tron", token: "USDT", kind: "burn", amountUsd: amount,
    txHash: hash, timestampMs: start + minute * 60_000,
  });
  let state = ingestEvents(emptyState(), [
    solana(0, "a"),
    solana(10, "b"),
    tron(0, "t1", 250_000_000),
    tron(0, "t2", 300_000_000),
    {
      chain: "ethereum", token: "USDT", kind: "mint", amountUsd: 250_000_000,
      txHash: "0xe1", timestampMs: start,
    },
    {
      chain: "ethereum", token: "USDT", kind: "mint", amountUsd: 300_000_000,
      txHash: "0xe2", timestampMs: start + 60_000,
    },
  ]);
  assert.equal(QUIET_MS, 5 * 60 * 1000);
  assert.equal(readyAlerts(state, start + 20 * 60_000, "live").length, 0);
  assert.equal(open(state, start + QUIET_MS - 1, "live").length, 2);
  assert.equal(open(state, start + 20 * 60_000, "live").length, 4);
  assert.equal(open(state, start + 10 * 60_000 + QUIET_MS - 1, "live").filter((alert) => alert.chain === "solana").length, 0);
  const ready = open(state, start + 10 * 60_000 + QUIET_MS, "live");
  const grouped = ready.find((alert) => alert.chain === "solana");
  assert.equal(grouped.count, 2);
  assert.equal(grouped.amountUsd, 500_000_000);
  assert.equal(ready.filter((alert) => alert.chain === "ethereum").length, 2);
  state = ingestEvents(state, [solana(39, "c")]);
  assert.equal(open(state, start + 40 * 60_000, "live").some((alert) => alert.chain === "solana"), false);
  const later = open(state, start + 39 * 60_000 + QUIET_MS, "live").find((alert) => alert.chain === "solana");
  assert.equal(later.count, 3);
  const burned = open(state, start + QUIET_MS, "live").find((alert) => alert.chain === "tron");
  assert.equal(burned.count, 2);
  assert.equal(burned.kind, "burn");
  const marked = markAlert(state, later, "dry-run", { at: "2026-11-23T20:00:00Z" });
  assert.equal(open(marked, start + 39 * 60_000 + QUIET_MS, "dry-run").some((alert) => alert.chain === "solana"), false);
  assert.equal(open(marked, start + 39 * 60_000 + QUIET_MS, "live").some((alert) => alert.chain === "solana"), true);
  const lived = markAlert(marked, later, "live", { at: "2026-11-23T20:10:00Z" });
  assert.equal(open(lived, start + 39 * 60_000 + QUIET_MS, "live").some((alert) => alert.chain === "solana"), false);
});

test("captions, hashes, and times follow the approved wording", () => {
  assert.equal(spellUsd(1_000_000_000), "1 billion");
  assert.equal(spellUsd(150_000_000), "150 million");
  assert.equal(spellUsd(2_500_000_000), "2.5 billion");
  assert.equal(spellUsd(10_000_000), "10 million");
  assert.equal(formatHeroAmount(1_000_000_000), "$1,000,000,000");
  assert.equal(formatHeroAmount(250_000_000), "$250,000,000");
  assert.equal(shortenHash("4xYz7aKp9mN3qR8sT2uV5wX1yZ6bC7dE8fG9hJ0kL2mN3pQ4rS5tU6vW7xY8zA9bCkP2m"), "4xYz7a…kP2m");
  assert.equal(shortenHash("0xcd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34"), "cd34ef…cd34");
  assert.equal(formatTxTime(Date.parse("2026-11-23T19:13:00Z")), "07:13 PM UTC");
  assert.equal(formatTxTime(Date.parse("2026-11-23T00:05:00Z")), "12:05 AM UTC");
  assert.equal(formatFooterDate(Date.parse("2026-11-23T19:20:00Z")), "Nov 23, 2026, 07:20 PM UTC");
  const [tron, solana, polygon, burn] = exampleAlerts();
  assert.equal(buildCaption(tron), "1 billion USDT has just been minted by Tether (@tether) on the TRON (@trondao) network.");
  assert.equal(buildCaption(solana), "1 billion USDC has just been minted by Circle (@circle) on the Solana (@solana) network in 4 transactions.");
  assert.equal(buildCaption(polygon), "10 million USDC has just been minted by Circle (@circle) on the Polygon (@0xPolygon) network.");
  assert.equal(buildCaption(burn), "100 million USDC has just been burned by Circle (@circle) on the Ethereum (@ethereum) network.");
  assert.equal(handles.chainXHandle("Tether"), "tether");
  assert.equal(handles.chainXHandle("Circle"), "circle");
  assert.equal(handles.chainXHandle("TRON"), "trondao");
  assert.equal(handles.chainXHandle("Solana"), "solana");
  assert.equal(handles.chainXHandle("Ethereum"), "ethereum");
  assert.equal(handles.chainXHandle("Polygon"), "0xPolygon");
  assert.equal(handles.chainXHandle("Arbitrum"), "arbitrum");
  assert.equal(handles.chainXHandle("Bitcoin"), null);
});

test("the card keeps the approved CSS and the single, grouped, and burn variants", () => {
  assert.match(APPROVED_CARD_CSS, /font-family:"InterCard";src:url\("\.\.\/assets\/InterVariable-opsz\.woff"\)/);
  assert.match(APPROVED_CARD_CSS, /width:1200px;height:675px/);
  assert.match(APPROVED_CARD_CSS, /--tether:#009393/);
  assert.match(APPROVED_CARD_CSS, /--tron:#EB0029/);
  assert.match(APPROVED_CARD_CSS, /--circle:#2775CA/);
  assert.match(APPROVED_CARD_CSS, /--polygon:#8247E5/);
  assert.match(APPROVED_CARD_CSS, /\.name-ethereum\{font-weight:600;color:#111\}/);
  assert.match(APPROVED_CARD_CSS, /linear-gradient\(90deg,var\(--solana\) 0%,var\(--solana-green\) 100%\)/);
  assert.doesNotMatch(APPROVED_CARD_CSS, /#D93A3A/);
  const [tron, solana, , burn] = exampleAlerts();
  const logos = { token: "usdt.png", chain: "tron.png" };
  const single = renderCardHtml(tron, logos);
  assert.equal(single.includes('class="sub"'), false);
  assert.match(single, /Transaction</);
  assert.doesNotMatch(single, /Transactions/);
  assert.match(single, />Mint</);
  assert.match(single, /\$1,000,000,000/);
  assert.match(single, /name-tether">Tether Treasury/);
  assert.match(single, /name-tron">Tron/);
  assert.match(single, /4f3a91…d5e6/);
  const grouped = renderCardHtml(solana, { token: "usdc.png", chain: "solana.png" });
  assert.match(grouped, /4 mints/);
  assert.match(grouped, /× \$250,000,000/);
  assert.match(grouped, /Transactions/);
  assert.match(grouped, /name-solana">Solana/);
  assert.equal(grouped.match(/class="tx"/g).length, 4);
  const uneven = renderCardHtml({
    ...solana,
    events: [
      { ...solana.events[0], amountUsd: 300_000_000 },
      ...solana.events.slice(1),
    ],
  }, logos);
  assert.match(uneven, /4 mints/);
  assert.equal(uneven.includes('class="sub-amount"'), false);
  const many = renderCardHtml({
    ...solana,
    count: 6,
    events: [
      ...solana.events,
      { txHash: "8extraaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaZZZZ", timestampMs: solana.timestampMs + 60_000, amountUsd: 250_000_000 },
      { txHash: "9extraaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaYYYY", timestampMs: solana.timestampMs + 120_000, amountUsd: 250_000_000 },
    ],
  }, logos);
  assert.match(many, /\+3 more/);
  assert.equal(many.match(/class="tx-hash"/g).length, 3);
  const burned = renderCardHtml(burn, { token: "usdc.png", chain: "ethereum.png" });
  assert.match(burned, />BURN</);
  assert.match(burned, /color:#D93A3A/);
  assert.match(burned, /Burned at <span class="name-circle">Circle Treasury/);
  assert.match(burned, /name-ethereum">Ethereum/);
  assert.equal(burned.includes('class="sub"'), false);
  assert.equal(burned.includes("http"), false);
});

test("logo order is approved, cache, fixed, DefiLlama, then an initial", () => {
  const approved = "https://assets.coingecko.com/coins/images/1/large/usd-coin.png";
  const cached = "data:image/png;base64,YQ==";
  const fixed = FIXED_LOGOS.usdc;
  const llama = "https://icons.llamao.fi/icons/protocols/usd-coin?w=96";
  const checked = (renderUrl, byteLength = 20) => ({ renderUrl, byteLength, contentType: "image/png" });
  const base = {
    dbAvailable: true,
    approvedUrlBySlug: { usdc: approved },
    cache: { usdc: { slug: "usdc", name: "USDC", approvedUrl: approved, contentType: "image/png", dataUrl: cached, byteLength: 9, updatedAt: "2026-11-01T00:00:00Z" } },
    images: { [approved]: checked("data:image/png;base64,YQI=", 40), [fixed]: checked(fixed), [llama]: checked(llama) },
    now: "2026-11-24T00:00:00Z",
  };
  assert.equal(planMintBurnLogos(base).choices.find((row) => row.slug === "usdc").source, "approved");
  assert.equal(planMintBurnLogos({ ...base, images: { ...base.images, [approved]: null } }).choices.find((row) => row.slug === "usdc").source, "cache");
  assert.equal(planMintBurnLogos({ ...base, dbAvailable: false, images: { [fixed]: checked(fixed), [llama]: checked(llama) } }).choices.find((row) => row.slug === "usdc").source, "cache");
  const fixedOnly = planMintBurnLogos({ dbAvailable: false, approvedUrlBySlug: {}, cache: {}, images: { [fixed]: checked(fixed) } });
  assert.equal(fixedOnly.choices.find((row) => row.slug === "usdc").source, "fixed");
  const llamaOnly = planMintBurnLogos({ dbAvailable: true, approvedUrlBySlug: { usdc: null }, cache: {}, images: { [llama]: checked(llama) } });
  assert.equal(llamaOnly.choices.find((row) => row.slug === "usdc").source, "defillama");
  const initial = planMintBurnLogos({ dbAvailable: true, approvedUrlBySlug: {}, cache: {}, images: {} });
  assert.equal(initial.choices.find((row) => row.slug === "ethereum").source, "initial");
  assert.equal(initial.choices.length, 7);
});

test("secret redaction and the workflow stay dry-run and unscheduled", async () => {
  const url = "https://api.etherscan.io/v2/api?chainid=1&apikey=super-secret&module=proxy";
  assert.equal(redactUrl(url).includes("super-secret"), false);
  assert.equal(redactUrl("https://api.helius.xyz/v0/addresses/abc/transactions?api-key=super-secret").includes("super-secret"), false);
  const workflow = await readFile(new URL("../.github/workflows/x-mint-burn.yml", import.meta.url), "utf8");
  const script = await readFile(new URL("../scripts/x-mint-burn.mjs", import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /default: true/);
  assert.doesNotMatch(workflow, /\n\s*schedule:/);
  assert.match(workflow, /X_DRY_RUN=true/);
  assert.match(workflow, /restore-posted-state\.mjs mint-burn/);
  assert.match(workflow, /ETHERSCAN_API_KEY/);
  assert.match(workflow, /TRONGRID_API_KEY/);
  assert.match(workflow, /TRONSCAN_API_KEY: \$\{\{ secrets\.TRONSCAN_API_KEY \}\}/);
  assert.match(workflow, /HELIUS_API_KEY/);
  assert.match(script, /X_DRY_RUN \?\? "true"/);
  assert.match(script, /Refusing to post a caption that contains a URL/);
  assert.doesNotMatch(workflow, /super-secret|api-key=/);
});

test("etherscan spaces calls and retries a rate limit", async () => {
  const key = "test-etherscan-key";
  let clock = 0;
  const waits = [];
  const calls = [];

  function jsonResponse(body) {
    return { ok: true, status: 200, json: async () => body };
  }

  function install(handler) {
    clock = 0;
    waits.length = 0;
    calls.length = 0;
    setEtherscanPace({
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      fetch: async (url, init) => {
        const parsed = new URL(url);
        const index = calls.length;
        calls.push({
          chainid: parsed.searchParams.get("chainid"),
          action: parsed.searchParams.get("action"),
          hasKey: parsed.searchParams.has("apikey"),
        });
        return handler(index, parsed, init);
      },
    });
  }

  try {
    install(() => jsonResponse({ jsonrpc: "2.0", id: 1, result: "0x10" }));
    await scanEthereumUsdt(null, key);
    await scanPolygonUsdc(null, key);
    assert.deepEqual(calls, [
      { chainid: "1", action: "eth_blockNumber", hasKey: true },
      { chainid: "137", action: "eth_blockNumber", hasKey: true },
    ]);
    assert.deepEqual(waits, [400]);

    const bodies = [
      { jsonrpc: "2.0", id: 1, error: { code: -32005, message: "Max calls per sec rate limit reached (3/sec)" } },
      { jsonrpc: "2.0", id: 1, result: "0x64" },
      { status: "0", message: "No records found", result: [] },
      { status: "0", message: "No records found", result: [] },
    ];
    install((index) => jsonResponse(bodies[index]));
    const scanned = await scanEthereumUsdt({ block: 80, primed: true }, key);
    assert.deepEqual(calls.map((call) => call.action), ["eth_blockNumber", "eth_blockNumber", "getLogs", "getLogs"]);
    assert.deepEqual(waits, [1500, 400, 400]);
    assert.equal(scanned.events.length, 0);
    assert.equal(JSON.stringify(scanned).includes(key), false);

    const rateLimited = { status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached (3/sec)" };
    install(() => jsonResponse(rateLimited));
    await assert.rejects(
      () => scanEthereumUsdt(null, key),
      (error) => {
        assert.match(error.message, /Etherscan eth_blockNumber failed: Max calls per sec rate limit reached \(3\/sec\)/);
        assert.equal(error.message.includes(key), false);
        assert.equal(error.message.includes("apikey"), false);
        return true;
      },
    );
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [1500, 1500]);

    install(() => {
      throw new Error("network down");
    });
    await assert.rejects(
      () => scanEthereumUsdt(null, key),
      (error) => {
        assert.match(error.message, /Mint\/burn request failed for https:\/\/api\.etherscan\.io/);
        assert.equal(error.message.includes(key), false);
        assert.equal(error.message.includes("apikey"), false);
        return true;
      },
    );
    assert.equal(calls.length, 1);
  } finally {
    setEtherscanPace();
  }
});

test("trongrid and helius space calls, retry 429, and send their keys", async () => {
  const tronKey = "test-trongrid-key";
  const heliusKey = "test-helius-key";
  let clock = 0;
  const waits = [];
  const calls = [];

  function jsonResponse(status, body, headers) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers?.[String(name).toLowerCase()] ?? null },
      json: async () => body,
    };
  }

  function install(handler) {
    clock = 0;
    waits.length = 0;
    calls.length = 0;
    setEtherscanPace({
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      fetch: async (url, init) => {
        const index = calls.length;
        calls.push({ url: String(url), init });
        return handler(index, new URL(url), init);
      },
    });
  }

  function assertTronKey(call) {
    assert.equal(call.init.headers["TRON-PRO-API-KEY"], tronKey);
    assert.equal(call.init.headers.accept, "application/json");
    assert.equal(call.url.includes(tronKey), false);
  }

  try {
    const recovered = [
      jsonResponse(429, { Error: "request rate exceeded" }),
      jsonResponse(200, { data: [], success: true }),
      jsonResponse(200, { data: [], success: true }),
    ];
    install((index) => recovered[index]);
    const scanned = await scanTronUsdt({ timestampMs: 1, primed: true }, tronKey);
    assert.equal(calls.length, 3);
    for (const call of calls) assertTronKey(call);
    assert.match(calls[0].url, /event_name=Issue/);
    assert.match(calls[2].url, /event_name=Redeem/);
    assert.deepEqual(waits, [1500, 350]);
    assert.equal(scanned.events.length, 0);
    assert.equal(JSON.stringify(scanned).includes(tronKey), false);

    const withRetryAfter = [
      jsonResponse(429, { error: "Too Many Requests" }, { "retry-after": "2" }),
      jsonResponse(200, { data: [], success: true }),
      jsonResponse(200, { data: [], success: true }),
    ];
    install((index) => withRetryAfter[index]);
    await scanTronUsdt({ timestampMs: 1, primed: true }, tronKey);
    for (const call of calls) assertTronKey(call);
    assert.deepEqual(waits, [2000, 350]);

    const rateLimitedBody = [
      jsonResponse(200, { success: false, error: "request rate exceeded" }),
      jsonResponse(200, { data: [], success: true }),
      jsonResponse(200, { data: [], success: true }),
    ];
    install((index) => rateLimitedBody[index]);
    await scanTronUsdt({ timestampMs: 1, primed: true }, tronKey);
    assert.deepEqual(waits, [1500, 350]);

    install(() => jsonResponse(429, { Error: "request rate exceeded" }));
    await assert.rejects(
      () => scanTronUsdt({ timestampMs: 1, primed: true }, tronKey),
      (error) => {
        assert.match(error.message, /Mint\/burn request failed for https:\/\/api\.trongrid\.io\/.* with HTTP 429\./);
        assert.equal(error.message.includes(tronKey), false);
        assert.equal(error.message.includes("TRON-PRO-API-KEY"), false);
        return true;
      },
    );
    assert.equal(calls.length, 4);
    assert.deepEqual(waits, [1500, 3000, 350]);
    for (const call of calls.slice(0, 3)) assertTronKey(call);
    assert.equal(calls[3].init.headers["TRON-PRO-API-KEY"], undefined);
    assert.equal(calls[3].url.includes(tronKey), false);

    install((index) => (index === 0 ? jsonResponse(429, { error: "rate limit" }) : jsonResponse(200, [])));
    await scanSolana("mint", null, heliusKey);
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [1500]);
    for (const call of calls) {
      const parsed = new URL(call.url);
      assert.equal(parsed.searchParams.get("api-key"), heliusKey);
      assert.equal(call.url.includes("api.helius.xyz"), true);
    }

    install(() => jsonResponse(200, []));
    await scanSolana("mint", null, heliusKey);
    await scanSolana("burn", null, heliusKey);
    assert.deepEqual(waits, [250]);
    assert.equal(new URL(calls[0].url).searchParams.get("api-key"), heliusKey);
    assert.equal(new URL(calls[1].url).searchParams.get("api-key"), heliusKey);

    install(() => {
      throw new Error("network down");
    });
    await assert.rejects(
      () => scanSolana("mint", null, heliusKey),
      (error) => {
        assert.match(error.message, /Mint\/burn request failed for https:\/\/api\.helius\.xyz/);
        assert.equal(error.message.includes(heliusKey), false);
        assert.equal(error.message.includes("api-key"), false);
        return true;
      },
    );
    assert.equal(calls.length, 1);
  } finally {
    setEtherscanPace();
  }
});

test("a tron failure keeps its cursor, logs a redacted body, and a keyless 429 can still succeed", async () => {
  const tronKey = "test-trongrid-key";
  const etherscanKey = "test-etherscan-key";
  const heliusKey = "test-helius-key";
  const secrets = { etherscan: etherscanKey, tron: tronKey, helius: heliusKey, missing: [] };
  const tronCursor = { timestampMs: 1_700_000_000_000, primed: true };
  const calls = [];
  const warnings = [];
  const originalWarn = console.warn;
  let mode = "isolate";

  function jsonResponse(status, body, headers) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers?.[String(name).toLowerCase()] ?? null },
      json: async () => body,
    };
  }

  function install() {
    calls.length = 0;
    setEtherscanPace({
      now: () => 0,
      sleep: async () => {},
      fetch: async (url, init) => {
        const href = String(url);
        calls.push({ url: href, init });
        if (href.includes("etherscan.io")) {
          if (mode === "all-fail") return jsonResponse(429, { message: "slow down", apikey: etherscanKey });
          return jsonResponse(200, { jsonrpc: "2.0", result: "0x10" });
        }
        if (href.includes("trongrid.io")) {
          const event = new URL(href).searchParams.get("event_name");
          const hasKey = init?.headers?.["TRON-PRO-API-KEY"] != null;
          if (mode === "keyless" && event === "Issue") return jsonResponse(200, { data: [], success: true });
          if (mode === "keyless" && !hasKey) {
            return jsonResponse(200, {
              success: true,
              data: [{
                event_name: "Redeem",
                contract_address: TOKEN_CONTRACTS.tron.USDT,
                transaction_id: "redeemhash",
                block_timestamp: 1_700_000_000_000,
                result: { amount: "250000000000000" },
              }],
            });
          }
          return jsonResponse(429, {
            Error: "runner ip limited",
            detail: `blocked ${tronKey} at the edge`,
            pad: "x".repeat(800),
          }, { "retry-after": "9" });
        }
        if (href.includes("helius.xyz")) {
          if (mode === "all-fail") return jsonResponse(429, { error: `rate limit ${heliusKey}` });
          return jsonResponse(200, [{ signature: "new-solana-signature", timestamp: 1_700_000_100 }]);
        }
        throw new Error(`unexpected mint/burn url ${href}`);
      },
    });
  }

  console.warn = (...args) => {
    warnings.push(args.map((part) => String(part)).join(" "));
  };

  try {
    mode = "isolate";
    install();
    const legacyChains = { chains: new Set(["ethereum", "polygon", "tron", "solana"]) };
    assert.deepEqual(scanJobNames(), []);
    const scanned = await scanAll({
      cursors: {
        "tron-usdt": tronCursor,
        "solana-usdc-mint": { signature: "old-mint-signature", timestampMs: 1, primed: true },
        "solana-usdc-burn": { signature: "old-burn-signature", timestampMs: 1, primed: true },
      },
    }, secrets, legacyChains);
    assert.deepEqual(scanned.cursors["tron-usdt"], tronCursor);
    assert.equal(scanned.cursors["solana-usdc-mint"].signature, "new-solana-signature");
    assert.equal(scanned.cursors["solana-usdc-burn"].signature, "new-solana-signature");
    assert.deepEqual(scanned.failures, ["tron-usdt"]);
    assert.match(scanned.notes.join("\n"), /tron-usdt failed and will be retried next run/);
    assert.equal(calls.some((call) => call.url.includes("helius.xyz")), true);
    assert.equal(calls.some((call) => call.url.includes("event_name=Redeem")), false);
    const bodyLines = warnings.filter((line) => line.includes("Body:"));
    assert.ok(bodyLines.length >= 1);
    for (const line of bodyLines) {
      assert.match(line, /Mint\/burn HTTP 429 /);
      assert.match(line, /Retry-After: 9/);
      assert.match(line, /runner ip limited/);
      assert.match(line, /blocked \[redacted\] at the edge/);
      const body = line.slice(line.indexOf("Body: ") + "Body: ".length);
      assert.ok(body.length <= 300, body);
    }
    for (const line of warnings) {
      assert.equal(line.includes(tronKey), false, line);
      assert.equal(line.includes(etherscanKey), false, line);
      assert.equal(line.includes(heliusKey), false, line);
    }

    mode = "keyless";
    warnings.length = 0;
    install();
    const recovered = await scanTronUsdt(tronCursor, tronKey);
    const tronCalls = calls.filter((call) => call.url.includes("trongrid.io"));
    assert.deepEqual(tronCalls.map((call) => ({
      event: new URL(call.url).searchParams.get("event_name"),
      hasKey: call.init.headers["TRON-PRO-API-KEY"] != null,
    })), [
      { event: "Issue", hasKey: true },
      { event: "Redeem", hasKey: true },
      { event: "Redeem", hasKey: true },
      { event: "Redeem", hasKey: true },
      { event: "Redeem", hasKey: false },
    ]);
    assert.equal(recovered.events.length, 1);
    assert.equal(recovered.events[0].kind, "burn");
    assert.equal(recovered.events[0].txHash, "redeemhash");
    assert.equal(recovered.cursor.primed, true);
    assert.equal(JSON.stringify(recovered).includes(tronKey), false);
    assert.ok(warnings.some((line) => /HTTP 429/.test(line) && /runner ip limited/.test(line) && /Retry-After: 9/.test(line)));
    for (const line of warnings) assert.equal(line.includes(tronKey), false, line);

    mode = "all-fail";
    warnings.length = 0;
    install();
    const previous = { cursors: { "tron-usdt": { ...tronCursor } } };
    await assert.rejects(
      () => scanAll(previous, secrets, legacyChains),
      (error) => {
        assert.match(error.message, /Mint\/burn scan failed for every source \(ethereum-usdt, ethereum-usdc, polygon-usdc, tron-usdt, solana-usdc-mint, solana-usdc-burn, solana-usdt-mint, solana-usdt-burn\)/);
        assert.equal(error.message.includes(tronKey), false);
        assert.equal(error.message.includes(etherscanKey), false);
        assert.equal(error.message.includes(heliusKey), false);
        return true;
      },
    );
    assert.deepEqual(previous.cursors["tron-usdt"], tronCursor);
    assert.equal(calls.some((call) => call.url.includes("helius.xyz")), true);
    for (const line of warnings) {
      assert.equal(line.includes(tronKey), false, line);
      assert.equal(line.includes(etherscanKey), false, line);
      assert.equal(line.includes(heliusKey), false, line);
    }
  } finally {
    console.warn = originalWarn;
    setEtherscanPace();
  }
});

test("tronscan is the primary tron usdt source and trongrid is the fallback", async () => {
  const scanKey = "test-tronscan-key";
  const tronKey = "test-trongrid-key";
  const cursorMs = 1_700_000_000_000;
  const cursor = { timestampMs: cursorMs, primed: true };
  const calls = [];
  const logs = [];
  const original = { log: console.log, warn: console.warn };
  let clock = 0;
  const waits = [];
  let mode = "success";

  function row(name, id, timestampMs, amount) {
    return {
      event_name: name,
      contract_address: TOKEN_CONTRACTS.tron.USDT,
      transaction_id: id,
      block_timestamp: timestampMs,
      block_number: 1,
      result: { amount },
    };
  }

  function jsonResponse(status, body, headers) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers?.[String(name).toLowerCase()] ?? null },
      json: async () => body,
    };
  }

  function install() {
    clock = 0;
    waits.length = 0;
    calls.length = 0;
    setEtherscanPace({
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      fetch: async (url, init) => {
        const href = String(url);
        calls.push({ url: href, init });
        if (href.includes("tronscanapi.com")) {
          const body = JSON.parse(init.body);
          if (mode === "fail") {
            return jsonResponse(429, {
              Error: "request rate exceeded",
              detail: `blocked ${scanKey} at the edge`,
            });
          }
          if (body.term === "Issue") {
            return jsonResponse(200, {
              event_list: [
                row("Issue", "issue-new", cursorMs + 300_000, "500000000000000"),
                row("Issue", "issue-equal", cursorMs, "900000000000000"),
                row("Issue", "issue-old", cursorMs - 1_000_000, "800000000000000"),
                row("Issue", "shared", cursorMs + 100_000, "250000000000000"),
              ],
            });
          }
          return jsonResponse(200, {
            event_list: [
              row("Redeem", "redeem-new", cursorMs + 200_000, "300000000000000"),
              row("Redeem", "shared", cursorMs + 100_000, "250000000000000"),
            ],
          });
        }
        if (href.includes("trongrid.io")) {
          const event = new URL(href).searchParams.get("event_name");
          if (mode === "grid" || mode === "fail") {
            return jsonResponse(200, {
              success: true,
              data: event === "Redeem" ? [row("Redeem", "grid-only", cursorMs + 5_000, "250000000000000")] : [],
            });
          }
          return jsonResponse(200, { success: true, data: [] });
        }
        if (href.includes("etherscan.io")) return jsonResponse(200, { jsonrpc: "2.0", result: "0x10" });
        if (href.includes("helius.xyz")) return jsonResponse(200, []);
        throw new Error(`unexpected mint/burn url ${href}`);
      },
    });
  }

  function tronscanCalls() {
    return calls.filter((call) => call.url.includes("tronscanapi.com"));
  }

  function assertScanKey(call) {
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.headers["TRON-PRO-API-KEY"], scanKey);
    assert.equal(call.init.headers.accept, "application/json");
    assert.equal(call.init.headers["content-type"], "application/json");
    const body = JSON.parse(call.init.body);
    assert.equal(body.contractAddress, "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
    assert.equal(call.url.includes(scanKey), false);
  }

  console.log = (...args) => logs.push(args.map(String).join(" "));
  console.warn = (...args) => logs.push(args.map(String).join(" "));

  try {
    const present = readSecrets({
      ETHERSCAN_API_KEY: "etherscan-secret",
      TRONGRID_API_KEY: "trongrid-secret",
      HELIUS_API_KEY: "helius-secret",
      TRONSCAN_API_KEY: "  tronscan-secret  ",
    });
    assert.equal(present.tronscan, "tronscan-secret");
    assert.deepEqual(present.missing, []);
    const absent = readSecrets({
      ETHERSCAN_API_KEY: "etherscan-secret",
      TRONGRID_API_KEY: "trongrid-secret",
      HELIUS_API_KEY: "helius-secret",
    });
    assert.equal(absent.tronscan, "");
    assert.deepEqual(absent.missing, []);

    mode = "success";
    install();
    logs.length = 0;
    const first = await scanTronUsdt(null, tronKey, scanKey);
    assert.equal(first.cursor.primed, false);
    assert.deepEqual(first.events, []);
    assert.equal(calls.length, 0);
    assert.equal(logs.some((line) => /Tronscan|TronGrid/.test(line)), false);

    install();
    logs.length = 0;
    const scanned = await scanTronUsdt(cursor, tronKey, `  ${scanKey}  `);
    const posted = tronscanCalls();
    assert.equal(posted.length, 2);
    for (const call of posted) assertScanKey(call);
    assert.deepEqual(posted.map((call) => JSON.parse(call.init.body).term), ["Issue", "Redeem"]);
    assert.equal(calls.some((call) => call.url.includes("trongrid.io")), false);
    assert.deepEqual(waits, [400]);
    assert.deepEqual(scanned.events.map((event) => ({
      kind: event.kind,
      txHash: event.txHash,
      amountUsd: event.amountUsd,
      timestampMs: event.timestampMs,
    })), [
      { kind: "mint", txHash: "shared", amountUsd: 250_000_000, timestampMs: cursorMs + 100_000 },
      { kind: "burn", txHash: "redeem-new", amountUsd: 300_000_000, timestampMs: cursorMs + 200_000 },
      { kind: "mint", txHash: "issue-new", amountUsd: 500_000_000, timestampMs: cursorMs + 300_000 },
    ]);
    assert.equal(scanned.cursor.primed, true);
    assert.equal(JSON.stringify(scanned).includes(scanKey), false);
    assert.equal(logs.join("\n").includes("Tron USDT scan used Tronscan."), true);
    for (const line of logs) assert.equal(line.includes(scanKey), false, line);

    mode = "fail";
    install();
    logs.length = 0;
    const fallback = await scanTronUsdt(cursor, tronKey, scanKey);
    const failedPosts = tronscanCalls();
    assert.equal(failedPosts.length, 3);
    for (const call of failedPosts) {
      assertScanKey(call);
      assert.equal(JSON.parse(call.init.body).term, "Issue");
    }
    const gridCalls = calls.filter((call) => call.url.includes("trongrid.io"));
    assert.deepEqual(gridCalls.map((call) => ({
      event: new URL(call.url).searchParams.get("event_name"),
      hasKey: call.init.headers["TRON-PRO-API-KEY"] === tronKey,
    })), [
      { event: "Issue", hasKey: true },
      { event: "Redeem", hasKey: true },
    ]);
    assert.deepEqual(waits, [1500, 3000, 350]);
    assert.equal(fallback.events.length, 1);
    assert.equal(fallback.events[0].txHash, "grid-only");
    assert.equal(fallback.events[0].kind, "burn");
    assert.equal(fallback.events[0].amountUsd, 250_000_000);
    assert.equal(logs.some((line) => line.includes("Body:") && line.includes("blocked [redacted] at the edge")), true);
    assert.equal(logs.some((line) => line.includes("Tronscan USDT scan failed; using TronGrid.")), true);
    assert.equal(logs.some((line) => line.includes("Tron USDT scan used TronGrid.")), true);
    for (const line of logs) {
      assert.equal(line.includes(scanKey), false, line);
      assert.equal(line.includes(tronKey), false, line);
    }

    mode = "grid";
    install();
    logs.length = 0;
    const grid = await scanTronUsdt(cursor, tronKey);
    assert.equal(tronscanCalls().length, 0);
    assert.equal(grid.events.length, 1);
    assert.equal(grid.events[0].txHash, "grid-only");
    assert.equal(grid.events[0].kind, "burn");
    assert.equal(grid.events[0].amountUsd, 250_000_000);
    assert.equal(logs.join("\n").includes("Tron USDT scan used TronGrid."), true);
    assert.equal(logs.some((line) => /Tronscan/.test(line)), false);

    mode = "success";
    install();
    logs.length = 0;
    const wired = await scanAll({ cursors: { "tron-usdt": cursor } }, {
      etherscan: "etherscan-secret",
      tron: tronKey,
      helius: "helius-secret",
      tronscan: scanKey,
      missing: [],
    }, { chains: new Set(["tron"]) });
    assert.equal(tronscanCalls().length, 2);
    assert.equal(calls.some((call) => call.url.includes("trongrid.io")), false);
    assert.deepEqual(wired.events.map((event) => event.txHash), ["shared", "redeem-new", "issue-new"]);
    assert.equal(wired.failures.length, 0);
    assert.equal(logs.join("\n").includes("Tron USDT scan used Tronscan."), true);
    for (const line of logs) {
      assert.equal(line.includes(scanKey), false, line);
      assert.equal(line.includes(tronKey), false, line);
    }
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    setEtherscanPace();
  }
});

test("daily tron scan uses tronscan first and a bad response leaves the day unmarked", async () => {
  const scanKey = "test-tronscan-key";
  const tronKey = "test-trongrid-key";
  const date = "2026-12-01";
  const { startMs, endMs } = utcDayBounds(date);
  const open = Date.parse("2026-12-02T03:30:00Z");
  const secrets = {
    etherscan: "etherscan-secret",
    tron: tronKey,
    helius: "helius-secret",
    tronscan: ` ${scanKey} `,
    missing: [],
  };
  const calls = [];
  const logs = [];
  const waits = [];
  const original = { log: console.log, warn: console.warn };
  let clock = 0;
  let queue = [];

  function row(name, id, timestampMs, amount = "500000000000000") {
    return {
      event_name: name,
      contract_address: TOKEN_CONTRACTS.tron.USDT,
      transaction_id: id,
      block_timestamp: timestampMs,
      result: { amount },
    };
  }

  function jsonResponse(status, body) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
    };
  }

  function ok(body) {
    return jsonResponse(200, body);
  }

  function limited() {
    return jsonResponse(429, { Error: "request rate exceeded" });
  }

  function install(responses) {
    clock = 0;
    waits.length = 0;
    calls.length = 0;
    queue = [...responses];
    setEtherscanPace({
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        const next = queue.shift();
        if (!next) throw new Error(`unexpected mint/burn call ${calls.length} ${url}`);
        return next;
      },
    });
  }

  async function run() {
    let state = emptyState();
    try {
      const scanned = await scanDailyChain("tron", date, secrets);
      const settled = settleDailyScan(state, "dry-run", "tron", date, scanned);
      return { ...settled, failed: false, scanned };
    } catch (error) {
      return { state, summary: null, note: "", failed: true, error };
    }
  }

  function assertSecretFree(error) {
    const text = `${logs.join("\n")}\n${error ? error.message : ""}`;
    assert.equal(text.includes(scanKey), false, text);
    assert.equal(text.includes(tronKey), false, text);
    for (const call of calls) {
      assert.equal(call.url.includes(scanKey), false);
      assert.equal(call.url.includes(tronKey), false);
    }
  }

  function dayMarked(state) {
    return state.daily["dry-run"][`tron:${date}`];
  }

  console.log = (...args) => logs.push(args.map(String).join(" "));
  console.warn = (...args) => logs.push(args.map(String).join(" "));

  try {
    const script = await readFile(new URL("../scripts/x-mint-burn.mjs", import.meta.url), "utf8");
    assert.match(script, /settleDailyScan\(state, mode, chain, decision\.date, scanned\)/);
    const retryAt = script.indexOf("daily scan failed and will be retried");
    const retry = script.slice(script.lastIndexOf("} catch (error) {", retryAt), retryAt);
    assert.equal(retry.includes("markDaily"), false);
    assert.equal(retry.includes("settleDailyScan"), false);

    install([
      ok({
        event_list: [
          row("Issue", "issue-open", startMs),
          row("Issue", "issue-open", startMs),
          row("Issue", "issue-before", startMs - 1),
          row("Issue", "issue-next", endMs),
        ],
      }),
      ok({
        event_list: [row("Redeem", "redeem-close", endMs - 1, "250000000000000")],
      }),
    ]);
    logs.length = 0;
    const hit = await run();
    assert.equal(hit.failed, false);
    assert.equal(hit.scanned.complete, true);
    assert.deepEqual(hit.scanned.events.map((event) => [event.kind, event.txHash, event.amountUsd]), [
      ["mint", "issue-open", 500_000_000],
      ["burn", "redeem-close", 250_000_000],
    ]);
    assert.equal(hit.summary.minted, 500_000_000);
    assert.equal(hit.summary.burned, 250_000_000);
    assert.equal(dayMarked(hit.state), undefined);
    assert.equal(hit.note, `tron ${date}: ready.`);
    assert.equal(calls.some((call) => call.url.includes("trongrid.io")), false);
    assert.deepEqual(calls.map((call) => JSON.parse(call.init.body).term), ["Issue", "Redeem"]);
    for (const call of calls) {
      assert.equal(call.init.method, "POST");
      assert.equal(call.init.headers["TRON-PRO-API-KEY"], scanKey);
      assert.equal(JSON.parse(call.init.body).contractAddress, TOKEN_CONTRACTS.tron.USDT);
      assert.equal(call.url.includes("apilist.tronscanapi.com"), true);
    }
    assert.deepEqual(waits, [400]);
    assert.equal(logs.join("\n").includes("Tron daily scan used Tronscan."), true);
    assertSecretFree();

    install([
      ok({ event_list: [], list: [] }),
      ok({ event_list: [] }),
    ]);
    logs.length = 0;
    const zero = await run();
    assert.equal(zero.failed, false);
    assert.equal(zero.summary, null);
    assert.deepEqual(zero.scanned.events, []);
    assert.equal(dayMarked(zero.state).status, "empty");
    assert.equal(zero.note, `tron ${date}: no treasury mint or burn.`);
    assert.equal(decideDaily(zero.state, "tron", open, "dry-run").action, "skip");
    assert.equal(decideDaily(zero.state, "tron", open, "dry-run").reason, "empty");
    assert.equal(calls.some((call) => call.url.includes("trongrid.io")), false);
    assert.equal(logs.join("\n").includes("Tron daily scan used Tronscan."), true);

    install([
      limited(), limited(), limited(),
      ok({ success: true, data: [row("Issue", "grid-issue", startMs + 5_000)] }),
      ok({ success: true, data: [row("Redeem", "grid-redeem", startMs + 8_000, "1000000000000")] }),
    ]);
    logs.length = 0;
    const fallback = await run();
    assert.equal(fallback.failed, false);
    assert.deepEqual(fallback.scanned.events.map((event) => [event.kind, event.txHash, event.amountUsd]), [
      ["mint", "grid-issue", 500_000_000],
      ["burn", "grid-redeem", 1_000_000],
    ]);
    assert.equal(logs.some((line) => line.startsWith("Tronscan daily scan failed; using TronGrid.")), true);
    assert.equal(logs.join("\n").includes("Tron daily scan used TronGrid."), true);
    const gridCalls = calls.filter((call) => call.url.includes("trongrid.io"));
    assert.deepEqual(gridCalls.map((call) => new URL(call.url).searchParams.get("event_name")), ["Issue", "Redeem"]);
    for (const call of gridCalls) {
      assert.equal(call.init.headers["TRON-PRO-API-KEY"], tronKey);
      const url = new URL(call.url);
      assert.equal(url.searchParams.get("min_timestamp"), String(startMs));
      assert.equal(url.searchParams.get("max_timestamp"), String(endMs - 1));
    }
    assertSecretFree();

    install([
      ok({}),
      limited(), limited(), limited(),
      ok({ success: true, data: [row("Issue", "keyless-issue", startMs + 9_000)] }),
      ok({ success: true, data: [] }),
    ]);
    logs.length = 0;
    const keyless = await run();
    assert.equal(keyless.failed, false);
    assert.deepEqual(keyless.scanned.events.map((event) => event.txHash), ["keyless-issue"]);
    const issueCalls = calls.filter((call) => call.url.includes("event_name=Issue"));
    assert.equal(issueCalls.at(-1).init.headers["TRON-PRO-API-KEY"], undefined);
    assert.equal(issueCalls.slice(0, -1).every((call) => call.init.headers["TRON-PRO-API-KEY"] === tronKey), true);
    assert.equal(logs.join("\n").includes("Tron daily scan used TronGrid."), true);
    assertSecretFree();

    install([
      limited(), limited(), limited(),
      limited(), limited(), limited(),
      ok({ success: true, data: [] }),
      ok({ success: true, data: [] }),
    ]);
    logs.length = 0;
    const keylessZero = await run();
    assert.equal(keylessZero.failed, false);
    assert.deepEqual(keylessZero.scanned.events, []);
    assert.equal(dayMarked(keylessZero.state).status, "empty");
    assert.equal(decideDaily(keylessZero.state, "tron", open, "dry-run").reason, "empty");
    const keylessIssue = calls.filter((call) => call.url.includes("event_name=Issue"));
    assert.equal(keylessIssue.at(-1).init.headers["TRON-PRO-API-KEY"], undefined);

    async function assertUnmarked(responses) {
      install(responses);
      logs.length = 0;
      const failed = await run();
      assert.equal(failed.failed, true);
      assert.ok(failed.error instanceof Error);
      assert.equal(dayMarked(failed.state), undefined);
      assert.equal(decideDaily(failed.state, "tron", open, "dry-run").action, "scan");
      assert.equal(decideDaily(failed.state, "tron", open, "dry-run").date, date);
      assertSecretFree(failed.error);
      return failed;
    }

    const bothLimited = await assertUnmarked([
      limited(), limited(), limited(),
      limited(), limited(), limited(),
      limited(),
    ]);
    assert.match(bothLimited.error.message, /HTTP 429/);
    assert.equal(calls.at(-1).init.headers["TRON-PRO-API-KEY"], undefined);

    await assertUnmarked([
      ok({ success: false, event_list: [] }),
      ok({ success: true }),
    ]);
    assert.match(logs.join("\n"), /Tronscan daily scan failed; using TronGrid\./);
    assert.equal(logs.join("\n").includes("Tron daily scan used TronGrid."), false);

    await assertUnmarked([
      ok({}),
      limited(), limited(), limited(),
      ok({}),
    ]);
    await assertUnmarked([
      ok({ event_list: null }),
      ok({ success: false, data: [] }),
    ]);
    await assertUnmarked([
      ok(null),
      limited(), limited(), limited(),
      ok(null),
    ]);
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    setEtherscanPace();
  }
});

test("daily cards sum the whole UTC day, hide quiet tokens, and do not post twice", () => {
  const day = "2026-11-30";
  const open = Date.parse("2026-12-01T01:00:00Z");
  const early = Date.parse("2026-12-01T00:30:00Z");
  const late = Date.parse("2026-12-01T09:00:00Z");
  assert.equal(decideDaily(emptyState(), "ethereum", open, "live").action, "scan");
  assert.equal(decideDaily(emptyState(), "ethereum", open, "live").date, day);
  assert.equal(decideDaily(emptyState(), "solana", open, "live").action, "wait");
  assert.equal(decideDaily(emptyState(), "ethereum", early, "live").action, "wait");
  assert.equal(decideDaily(emptyState(), "tron", late, "live").action, "skip-late");
  const filtered = summarizeDay("ethereum", [
    { chain: "ethereum", token: "USDC", kind: "mint", amountUsd: 1, txHash: "tiny", minter: TREASURY_MINTERS.ethereum, to: TREASURIES.ethereum },
    { chain: "ethereum", token: "USDC", kind: "mint", amountUsd: 50_000_000, txHash: "bridge", minter: "0xfd78ee919681417d192449715b2594ab58f5d002", to: TREASURIES.ethereum },
  ]);
  assert.equal(filtered.tokens.USDC.mint, 1);
  const solana = {
    chain: "solana",
    date: day,
    minted: 13_000_000_000,
    burned: 500_000_000,
    net: 12_500_000_000,
    tokens: {
      USDC: { mint: 10_000_000_000, burn: 400_000_000 },
      USDT: { mint: 3_000_000_000, burn: 100_000_000 },
    },
  };
  assert.equal(solana.minted, 13_000_000_000);
  assert.equal(solana.burned, 500_000_000);
  assert.equal(solana.net, 12_500_000_000);
  assert.equal(buildDailyCaption(solana), [
    "Solana (@solana) stablecoin supply increased by $12.5 billion on Nov 30, 2026.",
    "$13 billion was minted and $500 million was burned.",
    "",
    "USDC: +$9.6 billion",
    "USDT: +$2.9 billion",
  ].join("\n"));
  assert.equal(formatSignedHero(solana.net), "+$12,500,000,000");
  assert.equal(heroFontSize(formatSignedHero(solana.net)), 82);
  assert.ok(heroFontSize("+$100,000,000,000,000") < 82);
  const html = renderDailyCardHtml(solana, { tokens: { USDC: "usdc.png", USDT: "usdt.png" }, chain: "solana.png" });
  assert.match(DAILY_CARD_CSS, /width:1200px;height:675px/);
  assert.match(DAILY_CARD_CSS, /\.name-solana\{font-weight:600;line-height:1\.2/);
  assert.match(html, /label-solana">SOLANA/);
  assert.match(html, /\+\$12,500,000,000/);
  assert.match(html, /Nov 30, 2026 · 24h UTC/);
  assert.equal(html.includes("http"), false);
  const tron = summarizeDay("tron", [
    { chain: "tron", token: "USDT", kind: "burn", amountUsd: 2_000_000_000, txHash: "t1" },
  ]);
  tron.date = day;
  assert.equal(tron.tokens.USDC, undefined);
  assert.equal(buildDailyCaption(tron), [
    "TRON (@trondao) stablecoin supply decreased by $2 billion on Nov 30, 2026, with $2 billion burned and no mints.",
    "",
    "USDT: -$2 billion",
  ].join("\n"));
  const mintOnly = {
    chain: "solana",
    date: day,
    minted: 500_000_000,
    burned: 0,
    net: 500_000_000,
    tokens: { USDC: { mint: 500_000_000, burn: 0 } },
  };
  assert.equal(buildDailyCaption(mintOnly), [
    "Solana (@solana) stablecoin supply increased by $500 million on Nov 30, 2026, with $500 million minted and no burns.",
    "",
    "USDC: +$500 million",
  ].join("\n"));
  assert.doesNotMatch(buildDailyCaption(mintOnly), /was minted and/);
  assert.doesNotMatch(buildDailyCaption(tron), /was minted and/);
  const negative = renderDailyCardHtml({ ...tron, net: -2_000_000_000 }, { tokens: { USDT: "usdt.png" }, chain: "tron.png" });
  assert.match(negative, /color:#D93A3A/);
  assert.match(negative, /label-tron">TRON/);
  assert.doesNotMatch(negative, /usdc\.png/);
  const state = markDaily(emptyState(), "dry-run", "ethereum", day, "posted");
  assert.equal(decideDaily(state, "ethereum", open, "dry-run").action, "skip");
  assert.equal(decideDaily(state, "ethereum", open, "live").action, "scan");
  const quiet = summarizeDay("ethereum", []);
  assert.equal(quiet.minted + quiet.burned, 0);
});

test("arbitrum daily sums treasury events and a failed scan stays pending", async () => {
  const key = "test-etherscan-key";
  const date = "2026-12-02";
  const { startMs, endMs } = utcDayBounds(date);
  const open = Date.parse("2026-12-03T04:00:00Z");
  const secrets = { etherscan: key, tron: "tron-key", helius: "helius-key", missing: [] };
  const oft = "0x14e4a1b13bf7f943c8ff7c51fb60fa964a298d92";
  const bridge = "0x19330d10d9cc8751218eaf51e8885d058642e08a";
  const calls = [];
  const logs = [];
  const original = { log: console.log, warn: console.warn };
  let queue = [];

  assert.deepEqual([...DAILY_CHAINS], ["ethereum", "solana", "tron", "arbitrum", "polygon"]);
  assert.equal(DAILY_START_HOUR.arbitrum, 5);
  assert.equal(DAILY_START_MINUTE.arbitrum, 30);
  assert.deepEqual(scanJobNames(), []);
  assert.equal(decideDaily(emptyState(), "arbitrum", Date.parse("2026-12-03T02:29:00Z"), "dry-run").action, "wait");
  assert.equal(decideDaily(emptyState(), "arbitrum", open, "dry-run").date, date);
  assert.equal(decideDaily(emptyState(), "arbitrum", Date.parse("2026-12-03T09:00:00Z"), "dry-run").action, "skip-late");
  assert.equal(TOKEN_CONTRACTS.arbitrum.USDC, "0xaf88d065e77c8cc2239327c5edb3a432268e5831");
  assert.equal(TOKEN_CONTRACTS.arbitrum.USDT0, "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9");

  const checked = (renderUrl) => ({ renderUrl, byteLength: 20, contentType: "image/png" });
  const fixedLogo = planMintBurnLogos({
    dbAvailable: false,
    approvedUrlBySlug: {},
    cache: {},
    images: { [FIXED_LOGOS.arbitrum]: checked(FIXED_LOGOS.arbitrum) },
  }).choices.find((row) => row.slug === "arbitrum");
  assert.equal(fixedLogo.name, "Arbitrum");
  assert.equal(fixedLogo.source, "fixed");
  assert.equal(FIXED_LOGOS.arbitrum, "/logos/mint-burn/arbitrum.png");
  const llamaLogo = planMintBurnLogos({
    dbAvailable: true,
    approvedUrlBySlug: {},
    cache: {},
    images: { [DEFILLAMA_LOGOS.arbitrum]: checked(DEFILLAMA_LOGOS.arbitrum) },
  }).choices.find((row) => row.slug === "arbitrum");
  assert.equal(llamaLogo.source, "defillama");

  const workflow = await readFile(new URL("../.github/workflows/x-mint-burn.yml", import.meta.url), "utf8");
  const script = await readFile(new URL("../scripts/x-mint-burn.mjs", import.meta.url), "utf8");
  assert.match(workflow, /arbitrum\s+05:30\s+chain arbitrum/);
  assert.match(workflow, /\n {10}- arbitrum\n/);
  assert.doesNotMatch(workflow, /\n\s*schedule:/);
  assert.match(script, /chain === "ethereum" \|\| chain === "arbitrum" \|\| chain === "polygon"/);
  assert.match(script, /ethereum, solana, tron, arbitrum, polygon, or all/);

  function ok(body) {
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => body };
  }

  function limited() {
    return { ok: false, status: 429, headers: { get: () => null }, json: async () => ({ message: "rate limit" }) };
  }

  function logRow(token, topic, topics, usd, tx, ms) {
    return {
      address: TOKEN_CONTRACTS.arbitrum[token],
      topics: [topic, ...topics],
      data: padAmount(usd),
      timeStamp: `0x${Math.floor(ms / 1000).toString(16)}`,
      transactionHash: tx,
    };
  }

  function tx(from, to) {
    return ok({ jsonrpc: "2.0", result: { from, to } });
  }

  function install(responses) {
    calls.length = 0;
    queue = [...responses];
    setEtherscanPace({
      now: () => 0,
      sleep: async () => {},
      fetch: async (url) => {
        const parsed = new URL(url);
        calls.push({
          chainid: parsed.searchParams.get("chainid"),
          action: parsed.searchParams.get("action"),
          address: parsed.searchParams.get("address"),
          topic0: parsed.searchParams.get("topic0"),
          topic1: parsed.searchParams.get("topic1"),
          topic2: parsed.searchParams.get("topic2"),
          timestamp: parsed.searchParams.get("timestamp"),
          closest: parsed.searchParams.get("closest"),
          txhash: parsed.searchParams.get("txhash"),
          hasKey: parsed.searchParams.get("apikey") === key,
        });
        const next = queue.shift();
        if (!next) throw new Error(`unexpected etherscan call ${calls.length} ${parsed.searchParams.get("action")}`);
        return next;
      },
    });
  }

  async function run() {
    const state = emptyState();
    try {
      const scanned = await scanDailyChain("arbitrum", date, secrets);
      const settled = settleDailyScan(state, "dry-run", "arbitrum", date, scanned);
      return { ...settled, failed: false, scanned };
    } catch (error) {
      return { state, summary: null, note: "", failed: true, error };
    }
  }

  function dayMarked(state) {
    return state.daily["dry-run"][`arbitrum:${date}`];
  }

  function assertPending(result) {
    assert.equal(result.failed, true);
    assert.ok(result.error instanceof Error);
    assert.equal(dayMarked(result.state), undefined);
    assert.equal(decideDaily(result.state, "arbitrum", open, "dry-run").action, "scan");
    const text = `${logs.join("\n")}\n${result.error.message}`;
    assert.equal(text.includes(key), false, text);
    assert.equal(calls.every((call) => call.chainid === "42161" && call.hasKey), true);
  }

  const inside = startMs + 60_000;
  const head = ok({ jsonrpc: "2.0", result: "0x400" });
  const fromBlock = ok({ status: "1", message: "OK", result: "256" });
  const toBlock = ok({ status: "1", message: "OK", result: "512" });
  const usdcMint = logRow("USDC", TOPICS.mint, [padAddress(TREASURY_MINTERS.arbitrum), padAddress(TREASURIES.arbitrum)], 2_000_000, "0xusdc-mint", inside);
  const usdcBridge = logRow("USDC", TOPICS.mint, [padAddress(bridge), padAddress(TREASURIES.arbitrum)], 50_000_000, "0xusdc-bridge", inside);
  const usdcBurn = logRow("USDC", TOPICS.burn, [padAddress(TREASURIES.arbitrum)], 500_000, "0xusdc-burn", inside);
  const zero = padAddress("0x0000000000000000000000000000000000000000");
  const usdt0Mint = logRow("USDT0", TOPICS.transfer, [zero, padAddress("0x1111111111111111111111111111111111111111")], 3_000_000, "0xusdt0-mint", inside);
  const usdt0Oft = logRow("USDT0", TOPICS.transfer, [zero, padAddress("0x2222222222222222222222222222222222222222")], 20_000_000, "0xusdt0-oft", inside);
  const usdt0Late = logRow("USDT0", TOPICS.transfer, [zero, padAddress("0x3333333333333333333333333333333333333333")], 9_000_000, "0xusdt0-late", endMs);
  const usdt0Burn = logRow("USDT0", TOPICS.transfer, [padAddress("0x4444444444444444444444444444444444444444"), zero], 4_000_000, "0xusdt0-burn", inside);
  const usdt0User = logRow("USDT0", TOPICS.transfer, [padAddress("0x5555555555555555555555555555555555555555"), zero], 8_000_000, "0xusdt0-user", inside);
  const dayLogs = [
    head, fromBlock, toBlock,
    ok({ status: "1", message: "OK", result: [usdcMint, usdcBridge] }),
    ok({ status: "1", message: "OK", result: [usdcBurn] }),
    head, fromBlock, toBlock,
    ok({ status: "1", message: "OK", result: [usdt0Mint, usdt0Oft, usdt0Late] }),
    tx(ARBITRUM_USDT0_SAFE, TOKEN_CONTRACTS.arbitrum.USDT0),
    tx(ARBITRUM_USDT0_SAFE, oft),
    ok({ status: "1", message: "OK", result: [usdt0Burn, usdt0User] }),
    tx(ARBITRUM_USDT0_SAFE, TOKEN_CONTRACTS.arbitrum.USDT0),
    tx("0x6666666666666666666666666666666666666666", TOKEN_CONTRACTS.arbitrum.USDT0),
  ];

  console.log = (...args) => logs.push(args.map(String).join(" "));
  console.warn = (...args) => logs.push(args.map(String).join(" "));

  try {
    const instantCalls = [];
    setEtherscanPace({
      now: () => 0,
      sleep: async () => {},
      fetch: async (url) => {
        const chainid = new URL(url).searchParams.get("chainid");
        instantCalls.push(chainid);
        if (chainid === "42161") throw new Error("arbitrum instant scan ran");
        return ok({ jsonrpc: "2.0", result: "0x10" });
      },
    });
    const instant = await scanAll(emptyState(), secrets);
    assert.deepEqual(instantCalls, []);
    assert.deepEqual(instant.failures, []);
    assert.deepEqual(instant.events, []);

    install(dayLogs);
    logs.length = 0;
    const hit = await run();
    assert.equal(hit.failed, false);
    assert.equal(hit.scanned.complete, true);
    assert.equal(hit.summary.minted, 5_000_000);
    assert.equal(hit.summary.burned, 4_500_000);
    assert.equal(hit.summary.net, 500_000);
    assert.deepEqual(hit.summary.tokens.USDC, { mint: 2_000_000, burn: 500_000 });
    assert.deepEqual(hit.summary.tokens.USDT0, { mint: 3_000_000, burn: 4_000_000 });
    assert.equal(hit.scanned.events.some((event) => event.txHash === "0xusdc-bridge"), true);
    assert.equal(hit.scanned.events.some((event) => event.txHash === "0xusdt0-oft"), true);
    assert.equal(hit.scanned.events.some((event) => event.txHash === "0xusdt0-user"), false);
    assert.equal(hit.scanned.events.some((event) => event.txHash === "0xusdt0-late"), false);
    assert.equal(dayMarked(hit.state), undefined);
    assert.equal(hit.note, `arbitrum ${date}: ready.`);
    assert.equal(calls.every((call) => call.chainid === "42161" && call.hasKey), true);
    assert.deepEqual(calls.map((call) => call.action), [
      "eth_blockNumber", "getblocknobytime", "getblocknobytime", "getLogs", "getLogs",
      "eth_blockNumber", "getblocknobytime", "getblocknobytime", "getLogs",
      "eth_getTransactionByHash", "eth_getTransactionByHash",
      "getLogs",
      "eth_getTransactionByHash", "eth_getTransactionByHash",
    ]);
    const logCalls = calls.filter((call) => call.action === "getLogs");
    assert.deepEqual(logCalls.map((call) => call.address), [
      TOKEN_CONTRACTS.arbitrum.USDC,
      TOKEN_CONTRACTS.arbitrum.USDC,
      TOKEN_CONTRACTS.arbitrum.USDT0,
      TOKEN_CONTRACTS.arbitrum.USDT0,
    ]);
    assert.deepEqual(logCalls.map((call) => call.topic0), [TOPICS.mint, TOPICS.burn, TOPICS.transfer, TOPICS.transfer]);
    assert.equal(logCalls[2].topic1, `0x${"0".repeat(64)}`);
    assert.equal(logCalls[3].topic2, `0x${"0".repeat(64)}`);
    assert.deepEqual(calls.filter((call) => call.action === "eth_getTransactionByHash").map((call) => call.txhash), [
      "0xusdt0-mint", "0xusdt0-oft", "0xusdt0-burn", "0xusdt0-user",
    ]);
    assert.deepEqual(calls.filter((call) => call.action === "getblocknobytime").map((call) => [call.closest, call.timestamp]), [
      ["after", String(Math.floor(startMs / 1000))],
      ["before", String(Math.floor((endMs - 1000) / 1000))],
      ["after", String(Math.floor(startMs / 1000))],
      ["before", String(Math.floor((endMs - 1000) / 1000))],
    ]);
    const caption = buildDailyCaption({ ...hit.summary, date });
    assert.equal(caption, [
      "Arbitrum (@arbitrum) stablecoin supply increased by $0.5 million on Dec 2, 2026.",
      "$5 million was minted and $4.5 million was burned.",
      "",
      "USDC: +$1.5 million",
      "USDT0: -$1 million",
    ].join("\n"));
    assert.deepEqual(caption.match(/\(@[A-Za-z0-9_]+\)/g), ["(@arbitrum)"]);
    const html = renderDailyCardHtml(hit.summary, { tokens: { USDC: "usdc.png", USDT0: "usdt.png" }, chain: "arbitrum.png" });
    assert.match(html, /label-arbitrum">ARBITRUM/);
    assert.match(html, /name-arbitrum">Arbitrum/);
    assert.match(html, />USDT0</);
    assert.match(DAILY_CARD_CSS, /\.name-arbitrum\{font-weight:600;line-height:1\.2;color:#2d6bf3\}/);
    assert.match(DAILY_CARD_CSS, /\.label-arbitrum\{color:#2d6bf3\}/);

    install([
      head, fromBlock, toBlock,
      ok({ status: "0", message: "No records found", result: [] }),
      ok({ status: "0", message: "No records found", result: [] }),
      head, fromBlock, toBlock,
      ok({ status: "0", message: "No records found", result: [] }),
      ok({ status: "0", message: "No records found", result: [] }),
    ]);
    logs.length = 0;
    const zeroDay = await run();
    assert.equal(zeroDay.failed, false);
    assert.equal(zeroDay.summary, null);
    assert.deepEqual(zeroDay.scanned.events, []);
    assert.equal(dayMarked(zeroDay.state).status, "empty");
    assert.equal(zeroDay.note, `arbitrum ${date}: no treasury mint or burn.`);
    assert.equal(decideDaily(zeroDay.state, "arbitrum", open, "dry-run").action, "skip");
    assert.equal(decideDaily(zeroDay.state, "arbitrum", open, "dry-run").reason, "empty");
    assert.equal(calls.some((call) => call.action === "eth_getTransactionByHash"), false);

    install([
      ok({ jsonrpc: "2.0", result: "0x10" }),
      ok({ status: "1", message: "OK", result: "100" }),
      ok({ status: "1", message: "OK", result: "512" }),
    ]);
    logs.length = 0;
    const behind = await run();
    assert.equal(behind.failed, false);
    assert.equal(behind.scanned.complete, false);
    assert.equal(behind.summary, null);
    assert.equal(dayMarked(behind.state), undefined);
    assert.equal(decideDaily(behind.state, "arbitrum", open, "dry-run").action, "scan");
    assert.equal(calls.some((call) => call.action === "getLogs"), false);

    logs.length = 0;
    install([limited(), limited(), limited()]);
    const httpLimited = await run();
    assertPending(httpLimited);
    assert.match(httpLimited.error.message, /HTTP 429/);
    assert.equal(calls.length, 3);

    logs.length = 0;
    install([
      ok({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached" }),
      ok({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached" }),
      ok({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached" }),
    ]);
    const rateLimited = await run();
    assertPending(rateLimited);
    assert.match(rateLimited.error.message, /rate limit reached/);

    logs.length = 0;
    install([
      head, fromBlock, toBlock,
      ok({ status: "1", message: "OK", result: { logs: [] } }),
    ]);
    const malformed = await run();
    assertPending(malformed);
    assert.match(malformed.error.message, /was not a list/);

    logs.length = 0;
    install([
      head, fromBlock, toBlock,
      ok({ status: "1", message: "OK", result: null }),
    ]);
    const nullList = await run();
    assertPending(nullList);
    assert.match(nullList.error.message, /was not a list/);

    logs.length = 0;
    install([
      ...dayLogs.slice(0, 9),
      ok({ jsonrpc: "2.0", result: null }),
    ]);
    const missingTx = await run();
    assertPending(missingTx);
    assert.match(missingTx.error.message, /did not return the arbitrum transaction/);
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    setEtherscanPace();
  }
});

test("polygon daily sums native USDC and a failed scan stays pending", async () => {
  const key = "test-etherscan-key";
  const date = "2026-12-02";
  const { startMs, endMs } = utcDayBounds(date);
  const open = Date.parse("2026-12-03T03:00:00Z");
  const secrets = { etherscan: key, tron: "tron-key", helius: "helius-key", missing: [] };
  const bridge = "0x9daf8c91aefae50b9c0e69629d3f6ca40ca3b3fe";
  const calls = [];
  const logs = [];
  const original = { log: console.log, warn: console.warn };
  let queue = [];

  assert.equal(TOKEN_CONTRACTS.polygon.USDC, "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359");
  assert.equal(TOKEN_CONTRACTS.polygon.USDT, undefined);
  assert.equal(DAILY_START_HOUR.polygon, 6);
  assert.equal(DAILY_START_MINUTE.polygon, 0);
  assert.equal(decideDaily(emptyState(), "polygon", Date.parse("2026-12-03T02:59:00Z"), "dry-run").action, "wait");
  assert.equal(decideDaily(emptyState(), "polygon", open, "dry-run").action, "scan");
  assert.equal(decideDaily(emptyState(), "polygon", open, "dry-run").date, date);
  assert.equal(decideDaily(emptyState(), "polygon", Date.parse("2026-12-03T09:00:00Z"), "dry-run").action, "skip-late");
  const clocks = [
    ["ethereum", 4, 0, "2026-12-03T00:59:00Z", "2026-12-03T01:00:00Z"],
    ["solana", 4, 30, "2026-12-03T01:29:00Z", "2026-12-03T01:30:00Z"],
    ["tron", 5, 0, "2026-12-03T01:59:00Z", "2026-12-03T02:00:00Z"],
    ["arbitrum", 5, 30, "2026-12-03T02:29:00Z", "2026-12-03T02:30:00Z"],
    ["polygon", 6, 0, "2026-12-03T02:59:00Z", "2026-12-03T03:00:00Z"],
  ];
  for (const [chain, hour, minute, before, at] of clocks) {
    assert.equal(DAILY_START_HOUR[chain], hour, chain);
    assert.equal(DAILY_START_MINUTE[chain], minute, chain);
    assert.equal(decideDaily(emptyState(), chain, Date.parse(before), "dry-run").action, "wait", chain);
    assert.equal(decideDaily(emptyState(), chain, Date.parse(at), "dry-run").action, "scan", chain);
  }

  const checked = (renderUrl) => ({ renderUrl, byteLength: 20, contentType: "image/png" });
  const fixedLogo = planMintBurnLogos({
    dbAvailable: false,
    approvedUrlBySlug: {},
    cache: {},
    images: { [FIXED_LOGOS.polygon]: checked(FIXED_LOGOS.polygon) },
  }).choices.find((row) => row.slug === "polygon");
  assert.equal(fixedLogo.name, "Polygon");
  assert.equal(fixedLogo.source, "fixed");
  assert.equal(FIXED_LOGOS.polygon, "/logos/mint-burn/polygon.png");
  const llamaLogo = planMintBurnLogos({
    dbAvailable: true,
    approvedUrlBySlug: {},
    cache: {},
    images: { [DEFILLAMA_LOGOS.polygon]: checked(DEFILLAMA_LOGOS.polygon) },
  }).choices.find((row) => row.slug === "polygon");
  assert.equal(llamaLogo.source, "defillama");

  const workflow = await readFile(new URL("../.github/workflows/x-mint-burn.yml", import.meta.url), "utf8");
  const script = await readFile(new URL("../scripts/x-mint-burn.mjs", import.meta.url), "utf8");
  assert.match(workflow, /polygon\s+06:00\s+chain polygon/);
  assert.match(workflow, /\n {10}- polygon\n/);
  assert.doesNotMatch(workflow, /\n\s*schedule:/);
  assert.doesNotMatch(workflow, /\*\/5 \* \* \* \*/);
  assert.match(script, /no_instant_chains/);
  assert.match(script, /chain === "polygon"/);

  function ok(body) {
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => body };
  }

  function limited() {
    return { ok: false, status: 429, headers: { get: () => null }, json: async () => ({ message: "rate limit" }) };
  }

  function logRow(topic, topics, usd, tx, ms) {
    return {
      address: TOKEN_CONTRACTS.polygon.USDC,
      topics: [topic, ...topics],
      data: padAmount(usd),
      timeStamp: `0x${Math.floor(ms / 1000).toString(16)}`,
      transactionHash: tx,
    };
  }

  function install(responses) {
    calls.length = 0;
    queue = [...responses];
    setEtherscanPace({
      now: () => 0,
      sleep: async () => {},
      fetch: async (url) => {
        const parsed = new URL(url);
        calls.push({
          chainid: parsed.searchParams.get("chainid"),
          action: parsed.searchParams.get("action"),
          address: parsed.searchParams.get("address"),
          topic0: parsed.searchParams.get("topic0"),
          timestamp: parsed.searchParams.get("timestamp"),
          closest: parsed.searchParams.get("closest"),
          hasKey: parsed.searchParams.get("apikey") === key,
        });
        const next = queue.shift();
        if (!next) throw new Error(`unexpected etherscan call ${calls.length} ${parsed.searchParams.get("action")}`);
        return next;
      },
    });
  }

  async function run() {
    const state = emptyState();
    try {
      const scanned = await scanDailyChain("polygon", date, secrets);
      const settled = settleDailyScan(state, "dry-run", "polygon", date, scanned);
      return { ...settled, failed: false, scanned };
    } catch (error) {
      return { state, summary: null, note: "", failed: true, error };
    }
  }

  function dayMarked(state) {
    return state.daily["dry-run"][`polygon:${date}`];
  }

  function assertPending(result) {
    assert.equal(result.failed, true);
    assert.ok(result.error instanceof Error);
    assert.equal(dayMarked(result.state), undefined);
    assert.equal(decideDaily(result.state, "polygon", open, "dry-run").action, "scan");
    const text = `${logs.join("\n")}\n${result.error.message}`;
    assert.equal(text.includes(key), false, text);
    assert.equal(calls.every((call) => call.chainid === "137" && call.hasKey), true);
  }

  const inside = startMs + 60_000;
  const head = ok({ jsonrpc: "2.0", result: "0x400" });
  const fromBlock = ok({ status: "1", message: "OK", result: "256" });
  const toBlock = ok({ status: "1", message: "OK", result: "512" });
  const usdcMint = logRow(TOPICS.mint, [padAddress(TREASURY_MINTERS.polygon), padAddress(TREASURIES.polygon)], 2_000_000, "0xusdc-mint", inside);
  const usdcBridge = logRow(TOPICS.mint, [padAddress(bridge), padAddress(TREASURIES.polygon)], 50_000_000, "0xusdc-bridge", inside);
  const usdcLate = logRow(TOPICS.mint, [padAddress(TREASURY_MINTERS.polygon), padAddress(TREASURIES.polygon)], 9_000_000, "0xusdc-late", endMs);
  const usdcBurn = logRow(TOPICS.burn, [padAddress(TREASURIES.polygon)], 500_000, "0xusdc-burn", inside);

  console.log = (...args) => logs.push(args.map(String).join(" "));
  console.warn = (...args) => logs.push(args.map(String).join(" "));

  try {
    const instantCalls = [];
    setEtherscanPace({
      now: () => 0,
      sleep: async () => {},
      fetch: async (url) => {
        instantCalls.push(new URL(url).searchParams.get("chainid"));
        throw new Error("instant scan ran");
      },
    });
    const instant = await scanAll(emptyState(), secrets);
    assert.deepEqual(instantCalls, []);
    assert.deepEqual(instant.failures, []);
    assert.deepEqual(instant.events, []);
    assert.deepEqual(instant.cursors, {});

    install([
      head, fromBlock, toBlock,
      ok({ status: "1", message: "OK", result: [usdcMint, usdcBridge, usdcLate] }),
      ok({ status: "1", message: "OK", result: [usdcBurn] }),
    ]);
    logs.length = 0;
    const hit = await run();
    assert.equal(hit.failed, false);
    assert.equal(hit.scanned.complete, true);
    assert.equal(hit.summary.minted, 2_000_000);
    assert.equal(hit.summary.burned, 500_000);
    assert.equal(hit.summary.net, 1_500_000);
    assert.deepEqual(hit.summary.tokens, { USDC: { mint: 2_000_000, burn: 500_000 } });
    assert.equal(hit.summary.tokens.USDT, undefined);
    assert.equal(hit.scanned.events.some((event) => event.txHash === "0xusdc-bridge"), true);
    assert.equal(hit.scanned.events.some((event) => event.txHash === "0xusdc-late"), false);
    assert.equal(dayMarked(hit.state), undefined);
    assert.equal(hit.note, `polygon ${date}: ready.`);
    assert.equal(calls.every((call) => call.chainid === "137" && call.hasKey), true);
    assert.deepEqual(calls.map((call) => call.action), [
      "eth_blockNumber", "getblocknobytime", "getblocknobytime", "getLogs", "getLogs",
    ]);
    assert.deepEqual(calls.filter((call) => call.action === "getLogs").map((call) => call.address), [
      TOKEN_CONTRACTS.polygon.USDC,
      TOKEN_CONTRACTS.polygon.USDC,
    ]);
    assert.deepEqual(calls.filter((call) => call.action === "getLogs").map((call) => call.topic0), [TOPICS.mint, TOPICS.burn]);
    assert.equal(calls.some((call) => call.action === "eth_getTransactionByHash"), false);
    assert.deepEqual(calls.filter((call) => call.action === "getblocknobytime").map((call) => [call.closest, call.timestamp]), [
      ["after", String(Math.floor(startMs / 1000))],
      ["before", String(Math.floor((endMs - 1000) / 1000))],
    ]);
    const caption = buildDailyCaption({ ...hit.summary, date });
    assert.equal(caption, [
      "Polygon (@0xPolygon) stablecoin supply increased by $1.5 million on Dec 2, 2026.",
      "$2 million was minted and $0.5 million was burned.",
      "",
      "USDC: +$1.5 million",
    ].join("\n"));
    assert.deepEqual(caption.match(/\(@[A-Za-z0-9_]+\)/g), ["(@0xPolygon)"]);
    assert.ok(caption.match(/\(@[A-Za-z0-9_]+\)/g).length <= 3);
    const html = renderDailyCardHtml(hit.summary, { tokens: { USDC: "usdc.png" }, chain: "polygon.png" });
    assert.match(html, /label-polygon">POLYGON/);
    assert.match(html, /name-polygon">Polygon/);
    assert.match(html, />USDC</);
    assert.doesNotMatch(html, />USDT/);
    assert.match(DAILY_CARD_CSS, /\.name-polygon\{font-weight:600;line-height:1\.2;color:#8247E5\}/);
    assert.match(DAILY_CARD_CSS, /\.label-polygon\{color:#8247E5\}/);

    install([
      head, fromBlock, toBlock,
      ok({ status: "0", message: "No records found", result: [] }),
      ok({ status: "0", message: "No records found", result: [] }),
    ]);
    logs.length = 0;
    const zeroDay = await run();
    assert.equal(zeroDay.failed, false);
    assert.equal(zeroDay.summary, null);
    assert.deepEqual(zeroDay.scanned.events, []);
    assert.equal(dayMarked(zeroDay.state).status, "empty");
    assert.equal(zeroDay.note, `polygon ${date}: no treasury mint or burn.`);
    assert.equal(decideDaily(zeroDay.state, "polygon", open, "dry-run").action, "skip");
    assert.equal(decideDaily(zeroDay.state, "polygon", open, "dry-run").reason, "empty");

    install([
      ok({ jsonrpc: "2.0", result: "0x10" }),
      ok({ status: "1", message: "OK", result: "100" }),
      ok({ status: "1", message: "OK", result: "512" }),
    ]);
    logs.length = 0;
    const behind = await run();
    assert.equal(behind.failed, false);
    assert.equal(behind.scanned.complete, false);
    assert.equal(behind.summary, null);
    assert.equal(dayMarked(behind.state), undefined);
    assert.equal(decideDaily(behind.state, "polygon", open, "dry-run").action, "scan");
    assert.equal(calls.some((call) => call.action === "getLogs"), false);

    logs.length = 0;
    install([limited(), limited(), limited()]);
    const httpLimited = await run();
    assertPending(httpLimited);
    assert.match(httpLimited.error.message, /HTTP 429/);
    assert.equal(calls.length, 3);

    logs.length = 0;
    install([
      ok({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached" }),
      ok({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached" }),
      ok({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached" }),
    ]);
    const rateLimited = await run();
    assertPending(rateLimited);
    assert.match(rateLimited.error.message, /rate limit reached/);

    logs.length = 0;
    install([
      head, fromBlock, toBlock,
      ok({ status: "1", message: "OK", result: { logs: [] } }),
    ]);
    const malformed = await run();
    assertPending(malformed);
    assert.match(malformed.error.message, /was not a list/);

    logs.length = 0;
    install([
      head, fromBlock, toBlock,
      ok({ status: "1", message: "OK", result: null }),
    ]);
    const nullList = await run();
    assertPending(nullList);
    assert.match(nullList.error.message, /was not a list/);

    logs.length = 0;
    install([
      head, fromBlock, toBlock,
      ok({ status: "1", message: "OK", result: "" }),
    ]);
    const emptyShaped = await run();
    assertPending(emptyShaped);
    assert.match(emptyShaped.error.message, /was not a list/);
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    setEtherscanPace();
  }
});

test("instant mode with no chains exits successfully", async () => {
  const execFileAsync = promisify(execFile);
  const out = await mkdtemp(path.join(tmpdir(), "mint-burn-instant-"));
  const env = { ...process.env };
  for (const name of ["ETHERSCAN_API_KEY", "TRONGRID_API_KEY", "TRON_PRO_API_KEY", "HELIUS_API_KEY", "TRONSCAN_API_KEY", "DATABASE_URL"]) {
    delete env[name];
  }
  env.MINT_BURN_MODE = "instant";
  env.X_DRY_RUN = "true";
  env.MINT_BURN_OUT = out;
  env.MINT_BURN_STATE = path.join(out, "posted-state.json");
  const root = path.resolve(new URL("..", import.meta.url).pathname);
  const scanned = await execFileAsync(process.execPath, ["scripts/x-mint-burn.mjs", "--scan"], { cwd: root, env });
  assert.match(scanned.stdout, /Instant mint\/burn has no chains/);
  assert.equal(scanned.stderr, "");
  const result = JSON.parse(await readFile(path.join(out, "result.json"), "utf8"));
  assert.equal(result.reason, "no_instant_chains");
  assert.equal(result.posted, false);
  assert.equal(result.ready, 0);
  assert.equal(result.scanned, 0);
  const full = await execFileAsync(process.execPath, ["scripts/x-mint-burn.mjs"], { cwd: root, env });
  assert.match(full.stdout, /Instant mint\/burn has no chains/);
  assert.match(full.stdout, /No mint or burn is ready to post/);
  assert.equal(full.stderr, "");
});
