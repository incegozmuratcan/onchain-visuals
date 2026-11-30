#!/usr/bin/env node
/**
 * Render sample daily mint/burn cards. Does not call X or a chain API.
 *
 * Usage: node scripts/preview-daily-mint-burn-cards.mjs [out-dir]
 */
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderDailyCardHtml } from "../lib/mint-burn/card.mjs";
import { captureCardHtml } from "../lib/mint-burn/capture.mjs";
import { FIXED_LOGOS, planMintBurnLogos, sniffLogo } from "../lib/mint-burn/logos.mjs";
import { buildDailyCaption } from "../lib/mint-burn/rules.mjs";

const root = process.cwd();
const outDir = path.resolve(process.argv[2] || path.join(root, "artifacts", "mint-burn-daily-preview"));
const samples = [
  {
    name: "daily-solana.png",
    summary: {
      chain: "solana",
      date: "2026-11-30",
      minted: 13_000_000_000,
      burned: 500_000_000,
      net: 12_500_000_000,
      tokens: {
        USDC: { mint: 10_000_000_000, burn: 400_000_000 },
        USDT: { mint: 3_000_000_000, burn: 100_000_000 },
      },
    },
  },
  {
    name: "daily-ethereum.png",
    summary: {
      chain: "ethereum",
      date: "2026-11-30",
      minted: 800_000_000,
      burned: 150_000_000,
      net: 650_000_000,
      tokens: {
        USDC: { mint: 500_000_000, burn: 50_000_000 },
        USDT: { mint: 300_000_000, burn: 100_000_000 },
      },
    },
  },
  {
    name: "daily-tron.png",
    summary: {
      chain: "tron",
      date: "2026-11-30",
      minted: 1_200_000_000,
      burned: 200_000_000,
      net: 1_000_000_000,
      tokens: {
        USDT: { mint: 1_200_000_000, burn: 200_000_000 },
      },
    },
  },
  {
    name: "daily-ethereum-negative.png",
    summary: {
      chain: "ethereum",
      date: "2026-11-29",
      minted: 600_000_000,
      burned: 1_400_000_000,
      net: -800_000_000,
      tokens: {
        USDC: { mint: 400_000_000, burn: 700_000_000 },
        USDT: { mint: 200_000_000, burn: 700_000_000 },
      },
    },
  },
];

const images = {};
for (const [slug, url] of Object.entries(FIXED_LOGOS)) {
  const buf = await readFile(path.join(root, "public", url.slice(1)));
  const contentType = sniffLogo(buf);
  if (!contentType) throw new Error(`Fixed logo ${url} is not a readable image.`);
  images[url] = { renderUrl: url, byteLength: buf.byteLength, contentType };
}
const plan = planMintBurnLogos({ dbAvailable: false, approvedUrlBySlug: {}, cache: {}, images });
const bySlug = new Map(plan.choices.map((choice) => [choice.slug, choice]));

await mkdir(outDir, { recursive: true });
const { chromium } = await import("playwright");
const browser = await chromium.launch({ headless: true });
const captions = [];
try {
  for (const sample of samples) {
    const caption = buildDailyCaption(sample.summary);
    captions.push(`${sample.name}\n${caption}`);
    const work = await mkdtemp(path.join(tmpdir(), "mint-burn-daily-"));
    const cardDir = path.join(work, "cards");
    await mkdir(cardDir, { recursive: true });
    const tokenFiles = {};
    for (const token of Object.keys(sample.summary.tokens)) {
      const slug = token.toLowerCase();
      const file = `${slug}.png`;
      await copyFile(path.join(root, "public", bySlug.get(slug).url.slice(1)), path.join(cardDir, file));
      tokenFiles[token] = file;
    }
    const chainFile = `${sample.summary.chain}.png`;
    await copyFile(path.join(root, "public", bySlug.get(sample.summary.chain).url.slice(1)), path.join(cardDir, chainFile));
    const html = renderDailyCardHtml(sample.summary, { tokens: tokenFiles, chain: chainFile });
    await captureCardHtml(html, path.join(cardDir, "card.png"), browser);
    await copyFile(path.join(cardDir, "card.png"), path.join(outDir, sample.name));
    console.log(`${sample.name}\n${caption}\n`);
  }
} finally {
  await browser.close();
}
await writeFile(path.join(outDir, "captions.txt"), `${captions.join("\n\n")}\n`);

const share = process.env.MINT_BURN_SHARE_DIR;
if (share) {
  await mkdir(share, { recursive: true });
  for (const sample of samples) await copyFile(path.join(outDir, sample.name), path.join(share, sample.name));
}
