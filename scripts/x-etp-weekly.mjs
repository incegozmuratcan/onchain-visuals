#!/usr/bin/env node
/**
 * Render a European ETP weekly card and, only when a live run is requested,
 * publish it. Dry-run is the default.
 *
 *   node scripts/x-etp-weekly.mjs eu-btc-eth [--preflight] [--dev]
 *   node scripts/x-etp-weekly.mjs altcoin [--preflight] [--dev]
 *
 * Altcoin does not post unless CoinShares flows can be computed for the week.
 * That skip exits 0 and does not record the week.
 */
import { spawn } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { loadDocs } from "./etp/store.mjs";
import { coinsharesFlowsStatus, latestCompletedWeek } from "./etp/altcoin.mjs";
import { decideEtpWeeklyShare, readPostState, recordShare } from "./x-etp-weekly-gate.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const kind = process.argv[2];
const preflightOnly = process.argv.includes("--preflight");
const useDev = process.argv.includes("--dev");

const SPECS = {
  "eu-btc-eth": {
    slug: "eu-btc-eth-etp-weekly-flowboard",
    artifact: "eu-btc-eth-etp-weekly",
    outDir: "artifacts/x-eu-btc-eth-etp-weekly",
    publishPath: "/api/x/publish-eu-btc-eth-etp-weekly",
    captionFile: "lib/onchain/euBtcEthEtpWeeklyCaption.ts",
    captionExport: "buildEuBtcEthEtpWeeklyCaption",
    port: 4182,
    window: { weekday: 6, startHour: 20, label: "EU BTC+ETH ETP weekly posts Saturday 20:00–23:30 Europe/Istanbul." },
    pngName: "eu-btc-eth-etp-weekly.png",
    requireAssets: true,
    cardHeight: 1134,
  },
  altcoin: {
    slug: "altcoin-etp-flowboard",
    artifact: "altcoin-etp-weekly",
    outDir: "artifacts/x-altcoin-etp-weekly",
    publishPath: "/api/x/publish-altcoin-etp-weekly",
    captionFile: "lib/onchain/altcoinEtpWeeklyCaption.ts",
    captionExport: "buildAltcoinEtpWeeklyCaption",
    port: 4183,
    window: { weekday: 6, startHour: 16, label: "Altcoin ETP weekly posts Saturday 16:00–23:30 Europe/Istanbul." },
    pngName: "altcoin-etp-weekly.png",
    requireAssets: false,
    cardHeight: 1556,
  },
};

const spec = SPECS[kind];
if (!spec) {
  console.error("Usage: node scripts/x-etp-weekly.mjs <eu-btc-eth|altcoin> [--preflight] [--dev]");
  process.exit(1);
}

const port = Number(process.env.PORT || spec.port);
const base = `http://127.0.0.1:${port}`;
const outDir = path.join(root, spec.outDir);
const statePath = path.join(outDir, "posted-state.json");
const cardWidth = 1536;
const cardHeight = spec.cardHeight;

function livePostRequested() {
  const value = String(process.env.X_DRY_RUN ?? "true").trim().toLowerCase();
  return value === "false" || value === "0" || value === "off";
}

function pngSize(buffer) {
  const signature = "89504e470d0a1a0a";
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== signature) {
    throw new Error("Capture is not a PNG.");
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function loadCaptionBuilder() {
  const dir = await mkdtemp(path.join(tmpdir(), "etp-caption-"));
  const weekly = await readFile(path.join(root, "lib/onchain/btcEthEtfWeeklyCaption.ts"), "utf8");
  const handles = await readFile(path.join(root, "lib/share/chain-x-handles.ts"), "utf8");
  const caption = await readFile(path.join(root, spec.captionFile), "utf8");
  const compile = (source) =>
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  await writeFile(path.join(dir, "btcEthEtfWeeklyCaption.mjs"), compile(weekly));
  await writeFile(path.join(dir, "chain-x-handles.mjs"), compile(handles));
  const captionJs = compile(caption)
    .replaceAll('from "./btcEthEtfWeeklyCaption"', 'from "./btcEthEtfWeeklyCaption.mjs"')
    .replaceAll('from "@/lib/share/chain-x-handles"', 'from "./chain-x-handles.mjs"');
  await writeFile(path.join(dir, "caption.mjs"), captionJs);
  return import(pathToFileURL(path.join(dir, "caption.mjs")).href);
}

async function evaluateShare(dryRun) {
  const now = new Date();
  const dir = path.join(root, "data", "etp");
  const docs = await loadDocs(dir);
  const weekStart = docs.size ? latestCompletedWeek(now) : null;
  let block = null;
  if (!weekStart) {
    block = { reason: "incomplete", message: "No ETP snapshots to share." };
  } else if (kind === "altcoin") {
    const status = coinsharesFlowsStatus(docs, weekStart);
    if (!status.ok) block = { reason: "coinshares_flows", message: status.reason };
  }
  const posts = await readPostState(statePath);
  const decision = decideEtpWeeklyShare({
    weekStart,
    dryRun,
    posts,
    now,
    window: spec.window,
    block,
  });
  return { dryRun, decision };
}

async function writeGithubProceed(proceed) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  await appendFile(output, `proceed=${proceed ? "true" : "false"}\n`);
}

async function writeSkip(share) {
  await mkdir(outDir, { recursive: true });
  const result = {
    dryRun: share.dryRun,
    posted: false,
    skipped: true,
    reason: share.decision.reason,
    date: share.decision.date,
    message: share.decision.message,
  };
  await writeFile(path.join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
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
  const args = useDev
    ? [nextBin, "dev", "-p", String(port), "-H", "127.0.0.1"]
    : [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"];
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log = [];
  const append = (chunk) => {
    log.push(chunk.toString());
    if (log.join("").length > 200_000) log.shift();
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.logText = () => log.join("");
  return child;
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
    await page.goto(pageUrl, { waitUntil: "networkidle", timeout: 120_000 });
    const card = page.locator("[data-capture='share-card']");
    await card.waitFor({ state: "visible", timeout: 30_000 });
    await page.evaluate(async () => {
      if (document.fonts?.ready) await document.fonts.ready;
      await Promise.all([...document.images].map((img) => img.decode?.().catch(() => {}) ?? Promise.resolve()));
    });
    const text = await card.innerText();
    if (/DEMO/i.test(text)) throw new Error("Share card contains DEMO.");
    if (spec.requireAssets) {
      const assets = await page.locator("[data-asset]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-asset")));
      if (!assets.includes("BTC") || !assets.includes("ETH")) {
        throw new Error(`EU card is missing a panel: ${JSON.stringify(assets)}`);
      }
    }
    const box = await card.boundingBox();
    if (!box) throw new Error("Share card bounding box is missing.");
    if (Math.abs(box.width - cardWidth) > 1 || Math.abs(box.height - cardHeight) > 1) {
      throw new Error(`Share card measured ${box.width}×${box.height}; expected ${cardWidth}×${cardHeight}.`);
    }
    const png = await page.screenshot({
      type: "png",
      animations: "disabled",
      caret: "hide",
      clip: { x: box.x, y: box.y, width: cardWidth, height: cardHeight },
    });
    const dims = pngSize(png);
    if (dims.width !== cardWidth * 2 || dims.height !== cardHeight * 2) {
      throw new Error(`PNG is ${dims.width}×${dims.height}; expected ${cardWidth * 2}×${cardHeight * 2}.`);
    }
    if (png.length > 5 * 1024 * 1024) throw new Error(`PNG is ${png.length} bytes; X's image limit is 5 MB.`);
    return { png, dims };
  } finally {
    await browser.close();
  }
}

async function main() {
  const dryRun = !livePostRequested();
  const share = await evaluateShare(dryRun);
  if (preflightOnly) {
    await writeGithubProceed(share.decision.proceed);
    if (!share.decision.proceed) {
      console.log(share.decision.message);
      await writeSkip(share);
    }
    console.log(JSON.stringify({ preflight: true, ...share.decision, dryRun }, null, 2));
    return;
  }
  if (!share.decision.proceed) {
    console.log(share.decision.message);
    console.log(JSON.stringify(await writeSkip(share), null, 2));
    return;
  }
  const publishSecretProvided = Boolean(process.env.ONCHAIN_PUBLISH_SECRET);
  if (!publishSecretProvided) process.env.ONCHAIN_PUBLISH_SECRET = `local-${process.pid}`;
  const secret = refreshSecret();
  await mkdir(outDir, { recursive: true });
  const child = startServer();
  try {
    await waitForServer(child, `/api/charts/${spec.slug}?period=weekly`);
    const refresh = await fetch(`${base}/api/admin/onchain/refresh/${spec.slug}?period=weekly`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });
    if (!refresh.ok) {
      const payload = await refresh.json().catch(() => ({}));
      throw new Error(payload?.error || payload?.message || `Refresh failed with HTTP ${refresh.status}.`);
    }
    const chartResponse = await fetch(`${base}/api/charts/${spec.slug}?period=weekly`);
    const snapshot = await chartResponse.json().catch(() => null);
    if (!chartResponse.ok || !snapshot) {
      throw new Error(snapshot?.error || `Chart fetch failed with HTTP ${chartResponse.status}.`);
    }
    if (snapshot.metadata?.weekStart !== share.decision.date) {
      throw new Error(`Snapshot week ${snapshot.metadata?.weekStart} does not match ${share.decision.date}.`);
    }
    const captions = await loadCaptionBuilder();
    const board = snapshot.series?.cards?.[0];
    const caption = captions[spec.captionExport](board);
    const captured = await captureCard(`${base}/onchain/${spec.slug}?period=weekly&capture=1`);
    const pngPath = path.join(outDir, spec.pngName);
    await writeFile(pngPath, captured.png);
    await writeFile(path.join(outDir, "caption.txt"), `${caption}\n`);
    const result = {
      dryRun,
      posted: false,
      skipped: false,
      reason: null,
      date: share.decision.date,
      weekEnd: snapshot.metadata?.weekEnd || null,
      caption,
      image: {
        path: spec.pngName,
        width: captured.dims.width,
        height: captured.dims.height,
        bytes: captured.png.length,
      },
    };
    if (!dryRun) {
      const oauth1Ready = ["X_CONSUMER_KEY", "X_CONSUMER_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_TOKEN_SECRET"].every(
        (name) => String(process.env[name] || "").trim(),
      );
      if (!publishSecretProvided || !oauth1Ready) {
        throw new Error("Refusing to post: set ONCHAIN_PUBLISH_SECRET and the @OnchainVis OAuth 1.0a secrets, with X_DRY_RUN=false.");
      }
      const publish = await fetch(`${base}${spec.publishPath}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${process.env.ONCHAIN_PUBLISH_SECRET}`,
        },
        body: JSON.stringify({
          date: share.decision.date,
          imageDataUrl: `data:image/png;base64,${captured.png.toString("base64")}`,
        }),
      });
      const payload = await publish.json().catch(() => ({}));
      if (!publish.ok || !payload?.success) {
        throw new Error(payload?.error?.message || `Publish route failed with HTTP ${publish.status}.`);
      }
      if (payload.dryRun) throw new Error("Publish route stayed in dry-run. Set X_DRY_RUN=false on the server process.");
      result.posted = true;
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
    console.log(JSON.stringify({ dryRun: result.dryRun, posted: result.posted, date: result.date, caption: result.caption, image: result.image }, null, 2));
  } catch (error) {
    await writeFile(path.join(outDir, "server.log"), child.logText()).catch(() => {});
    throw error;
  } finally {
    if (child.exitCode == null) child.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
