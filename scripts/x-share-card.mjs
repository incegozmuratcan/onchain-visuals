#!/usr/bin/env node
/**
 * Render one of the new share cards and optionally post it.
 *
 * Usage: node scripts/x-share-card.mjs <kind> [--preflight] [--preview]
 * Kinds: protocol-weekly, protocol-monthly, protocol-yearly,
 *        chain-yearly, stablecoin-yearly, etf-yearly
 *
 * Dry-run by default. Only the latest closed/current period may post.
 * A period already recorded, or older than the newest recorded period, is skipped.
 * --preview skips the share gate, never posts to X, and writes only to file.
 */
import { spawn } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decideLatestPeriodShare, readPostState, recordShare } from "./x-share-card-gate.mjs";

const kind = process.argv.find((arg) =>
  ["protocol-weekly", "protocol-monthly", "protocol-yearly", "chain-yearly", "stablecoin-yearly", "etf-yearly"].includes(arg),
);
if (!kind) {
  console.error("Pass protocol-weekly, protocol-monthly, protocol-yearly, chain-yearly, stablecoin-yearly, or etf-yearly.");
  process.exit(1);
}

const SPECS = {
  "protocol-weekly": {
    slug: "protocol-revenue-weekly",
    period: "weekly",
    layout: "protocol-revenue-weekly",
    badge: "7D",
    artifact: "protocol-revenue-weekly",
    publishPath: "/api/x/publish-protocol-revenue-weekly",
    label: "protocol revenue week",
    port: 4181,
  },
  "protocol-monthly": {
    slug: "protocol-revenue-monthly",
    period: "monthly",
    layout: "protocol-revenue-monthly",
    badge: "1M",
    artifact: "protocol-revenue-monthly",
    publishPath: "/api/x/publish-protocol-revenue-monthly",
    label: "protocol revenue month",
    port: 4182,
  },
  "protocol-yearly": {
    slug: "protocol-revenue-yearly",
    period: "yearly",
    layout: "protocol-revenue-yearly",
    badge: "1Y",
    artifact: "protocol-revenue-yearly",
    publishPath: "/api/x/publish-protocol-revenue-yearly",
    label: "protocol revenue year",
    port: 4183,
  },
  "chain-yearly": {
    slug: "chain-revenue-yearly",
    period: "yearly",
    layout: "chain-revenue-yearly",
    badge: "1Y",
    artifact: "chain-revenue-yearly",
    publishPath: "/api/x/publish-chain-revenue-yearly",
    label: "chain revenue year",
    port: 4184,
  },
  "stablecoin-yearly": {
    slug: "chain-stablecoin-supply-yearly",
    period: "yearly",
    layout: "stablecoin-supply-yearly",
    badge: "1Y",
    artifact: "chain-stablecoin-supply-yearly",
    publishPath: "/api/x/publish-chain-stablecoin-supply-yearly",
    label: "stablecoin supply year",
    port: 4185,
  },
  "etf-yearly": {
    slug: "btc-eth-etf-yearly-flowboard",
    period: "yearly",
    layout: "btc-eth-yearly-split",
    badge: null,
    artifact: "btc-eth-etf-yearly",
    publishPath: "/api/x/publish-btc-eth-etf-yearly",
    label: "ETF year",
    port: 4186,
  },
};

const spec = SPECS[kind];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || spec.port);
const base = `http://127.0.0.1:${port}`;
const outDir = path.join(root, "artifacts", `x-${spec.artifact}`);
const statePath = path.join(outDir, "posted-state.json");
process.env.CHAIN_REVENUE_LOGO_STATE = statePath;
const preflightOnly = process.argv.includes("--preflight");
const previewMode = process.argv.includes("--preview");
function readOutPath() {
  const eq = process.argv.find((arg) => arg.startsWith("--out="));
  if (eq) return eq.slice("--out=".length);
  const i = process.argv.indexOf("--out");
  return i !== -1 ? process.argv[i + 1] || null : null;
}
const outPath = previewMode ? readOutPath() : null;
const cardWidth = 1536;
const cardHeight = 1134;

function livePostRequested() {
  const value = String(process.env.X_DRY_RUN ?? "true").trim().toLowerCase();
  return value === "false" || value === "0" || value === "off";
}

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
    throw new Error("Capture is not a PNG.");
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function writeGithubProceed(proceed) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  await appendFile(output, `proceed=${proceed ? "true" : "false"}\n`);
}

function refreshSecret() {
  if (!process.env.ONCHAIN_REFRESH_SECRET && !process.env.CRON_SECRET) {
    process.env.ONCHAIN_REFRESH_SECRET = `gha-local-${process.pid}`;
  }
  return process.env.ONCHAIN_REFRESH_SECRET || process.env.CRON_SECRET;
}

async function waitForServer(child, readyPath) {
  const readyUrl = `${base}${readyPath}`;
  const deadline = Date.now() + 180_000;
  let lastError = "server did not respond";
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`Next.js exited early with code ${child.exitCode}.`);
    try {
      const response = await fetch(readyUrl, { signal: AbortSignal.timeout(60_000) });
      if (response.status < 500) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  throw new Error(`Next.js did not become ready: ${lastError}`);
}

function startServer() {
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: root,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log = [];
  child.stdout.on("data", (chunk) => log.push(chunk.toString()));
  child.stderr.on("data", (chunk) => log.push(chunk.toString()));
  child.logText = () => log.join("");
  return child;
}

async function evaluateShare(dryRun) {
  const secret = refreshSecret();
  if (!process.env.ONCHAIN_PUBLISH_SECRET) process.env.ONCHAIN_PUBLISH_SECRET = `local-${process.pid}`;
  const child = startServer();
  try {
    await waitForServer(child, `/api/charts/${spec.slug}?period=${spec.period}`);
    const refresh = await fetch(`${base}/api/admin/onchain/refresh/${spec.slug}?period=${spec.period}`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });
    const snapshot = await refresh.json().catch(() => ({}));
    if (!refresh.ok) throw new Error(snapshot?.error || snapshot?.message || `Refresh failed with HTTP ${refresh.status}.`);
    const assessment = {
      start: snapshot?.metadata?.periodStart,
      end: snapshot?.metadata?.periodEnd,
      complete: snapshot?.status === "active" && snapshot?.freshness?.status === "fresh" && snapshot?.metadata?.coverage?.complete !== false,
      message: snapshot?.freshness?.message || snapshot?.metadata?.coverage?.message,
    };
    const posts = await readPostState(statePath);
    const decision = decideLatestPeriodShare({
      assessment,
      expectedStart: assessment.start,
      dryRun,
      posts,
      label: spec.label,
    });
    return { child, snapshot, decision, dryRun };
  } catch (error) {
    if (child.exitCode == null) child.kill("SIGTERM");
    throw error;
  }
}

async function captureCard(pageUrl) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: cardWidth, height: cardHeight },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto(pageUrl, { waitUntil: "networkidle", timeout: 180_000 });
    const card = page.locator("[data-capture='share-card']");
    await card.waitFor({ state: "visible", timeout: 60_000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => img.decode?.().catch(() => {}) ?? Promise.resolve()));
    });
    const fit = page.locator("[data-name-fit='ready']");
    if (await fit.count()) await fit.waitFor({ state: "attached", timeout: 30_000 });
    await page.waitForTimeout(250);
    const demo = await page.locator("body").innerText();
    if (/\bDEMO\b/.test(demo)) throw new Error("Card text contains DEMO.");
    if (/Hyperliquid L1/.test(demo)) throw new Error("Card text contains Hyperliquid L1.");
    const box = await card.boundingBox();
    if (!box) throw new Error("Share card bounding box is missing.");
    const png = await page.screenshot({
      type: "png",
      animations: "disabled",
      caret: "hide",
      clip: { x: box.x, y: box.y, width: cardWidth, height: cardHeight },
    });
    return { png, dims: pngSize(png) };
  } finally {
    await browser.close();
  }
}

async function main() {
  const dryRun = !livePostRequested();
  await mkdir(outDir, { recursive: true });
  
  // Preview mode: skip share gate, never post to X, write only to file
  if (previewMode) {
    const pageUrl = `${base}/onchain/${spec.slug}?period=${spec.period}&capture=1`;
    const child = startServer();
    try {
      await waitForServer(child, `/api/charts/${spec.slug}?period=${spec.period}`);
      const captured = await captureCard(pageUrl);
      const pngName = `${spec.artifact}.png`;
      const result = {
        mode: "preview",
        posted: false,
        date: new Date().toISOString(),
        caption: "",
        image: { path: pngName, width: captured.dims.width, height: captured.dims.height, bytes: captured.png.length },
      };
      const outPathFull = outPath || path.join(outDir, pngName);
      await mkdir(path.dirname(outPathFull), { recursive: true });
      await writeFile(outPathFull, captured.png);
      await writeFile(path.join(outDir, "caption.txt"), "Preview mode - no caption\n");
      await writeFile(path.join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
      console.log(`Preview mode: card written to ${outPathFull} (${captured.png.length} bytes)`);
      console.log(JSON.stringify(result, null, 2));
    } finally {
      if (child.exitCode == null) child.kill("SIGTERM");
    }
    return;
  }
  
  if (preflightOnly) {
    // Preflight still needs a built app for a live data check. If the app is
    // not built, treat the period as eligible so the workflow can build next.
    try {
      const share = await evaluateShare(dryRun);
      share.child.kill("SIGTERM");
      await writeGithubProceed(share.decision.proceed);
      console.log(share.decision.message);
      console.log(JSON.stringify({ preflight: true, ...share.decision, dryRun }, null, 2));
    } catch (error) {
      await writeGithubProceed(true);
      console.log(`Preflight deferred until render: ${error instanceof Error ? error.message : error}`);
    }
    return;
  }
  const share = await evaluateShare(dryRun);
  try {
    if (!share.decision.proceed) {
      const skipped = {
        dryRun,
        posted: false,
        skipped: true,
        reason: share.decision.reason,
        date: share.decision.date,
        message: share.decision.message,
      };
      await writeFile(path.join(outDir, "result.json"), `${JSON.stringify(skipped, null, 2)}\n`);
      console.log(JSON.stringify(skipped, null, 2));
      return;
    }
    const snapshot = share.snapshot;
    if (snapshot.metadata?.layout !== spec.layout) {
      throw new Error(`Snapshot layout ${snapshot.metadata?.layout} does not match ${spec.layout}.`);
    }
    const caption = String(snapshot.metadata?.caption || snapshot.insights?.[0] || "");
    const captured = await captureCard(`${base}/onchain/${spec.slug}?period=${spec.period}&capture=1`);
    const pngName = `${spec.artifact}.png`;
    await writeFile(path.join(outDir, pngName), captured.png);
    await writeFile(path.join(outDir, "caption.txt"), `${caption}\n`);
    const result = {
      dryRun,
      posted: false,
      skipped: false,
      date: snapshot.metadata.periodStart,
      periodEnd: snapshot.metadata.periodEnd,
      caption,
      image: { path: pngName, width: captured.dims.width, height: captured.dims.height, bytes: captured.png.length },
    };
    if (!dryRun) {
      const publish = await fetch(`${base}${spec.publishPath}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${process.env.ONCHAIN_PUBLISH_SECRET}`,
        },
        body: JSON.stringify({
          date: snapshot.metadata.periodStart,
          imageDataUrl: `data:image/png;base64,${captured.png.toString("base64")}`,
        }),
      });
      const payload = await publish.json().catch(() => ({}));
      if (!publish.ok || !payload?.success) {
        throw new Error(payload?.error?.message || `Publish route failed with HTTP ${publish.status}.`);
      }
      result.posted = !payload.dryRun;
      result.postId = payload.postId;
      result.postUrl = payload.postUrl;
    }
    await recordShare(statePath, {
      date: result.date,
      mode: dryRun ? "dry-run" : "live",
      at: new Date().toISOString(),
      postId: result.postId || null,
      postUrl: result.postUrl || null,
    });
    await writeFile(path.join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (share.child.exitCode == null) share.child.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
