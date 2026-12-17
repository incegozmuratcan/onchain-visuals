#!/usr/bin/env node
/**
 * Render the combined BTC+ETH ETF daily Flowboard (CSS 1536×1024, PNG at 2×) and write a caption.
 *
 * Dry-run by default: writes artifacts/x-btc-eth-etf-daily/{png,caption,result}
 * and does not call X. A live post happens only when X_DRY_RUN is exactly
 * false (or 0 / off), ONCHAIN_PUBLISH_SECRET is set, the four OAuth 1.0a
 * secrets below are set, and CAPTURE_PREVIEW is unset.
 *
 * The refresh target is btc-eth-etf-daily-flowboard. That snapshot fetches the
 * Farside BTC and ETH tables together in buildBtcEthDailySplit. The card does
 * not read the separate btc-etf-flowboard or eth-etf-flowboard snapshots.
 *
 * Each run posts at most one session: the latest NYSE session that is newer
 * than the latest date in posted-state.json and is fully filled on both BTC
 * and ETH. When several ready sessions are pending, only that latest one is
 * posted. The older pending sessions are recorded in posted-state.json and
 * are never posted later. Every issuer cell must be a real number or an
 * explicit 0. A dash, blank, or missing cell is incomplete unless
 * data/farside-overrides.json filled that '-' or blank, or the BTC TBIT cell
 * was filled from data/tbit-shares.json. A number Farside printed is kept. A
 * manual override wins over the TBIT fallback. A trailing row of only dashes
 * is Farside's empty next-day shell and is not a session. An unready session
 * newer than the chosen day exits 0 so the next pass can retry it. A session
 * older than the latest posted date is never posted. The card and caption use
 * that chosen session date, even when a later session already exists
 * (ETF_DAILY_SESSION).
 *
 * X_CONSUMER_KEY, X_CONSUMER_SECRET, X_ACCESS_TOKEN, and
 * X_ACCESS_TOKEN_SECRET are the @OnchainVis OAuth 1.0 Keys (Read and write).
 * X_USER_ACCESS_TOKEN is not used; that OAuth 2.0 bearer cannot upload media.
 */
import { spawn } from "node:child_process";
import { appendFile, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import ts from "typescript";
import { selectDailyEtfSession, readPostState, readSkippedDates, recordShare, recordSkippedDates } from "./x-btc-eth-etf-share-gate.mjs";
import { loadFarsideModule as loadBundledFarside } from "./load-farside.mjs";
import { notFreshMessage, writeNotFreshSkip } from "./x-not-fresh.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 4173);
const base = `http://127.0.0.1:${port}`;
const preview = String(process.env.CAPTURE_PREVIEW || "").trim();
const outDir = path.join(root, "artifacts", "x-btc-eth-etf-daily");
const statePath = process.env.X_ETF_POST_STATE
  ? path.resolve(process.env.X_ETF_POST_STATE)
  : path.join(outDir, "posted-state.json");
const datasetSlug = "btc-eth-etf-daily-flowboard";
const useDev = process.argv.includes("--dev");
const preflightOnly = process.argv.includes("--preflight");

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

let farsideModule;
let weekModule;

async function loadFarsideModule() {
  if (!farsideModule) farsideModule = loadBundledFarside(root, "farside-share-");
  return farsideModule;
}

async function loadWeekModule() {
  if (!weekModule) {
    const source = await readFile(path.join(root, "lib/onchain/btcEthEtfWeek.ts"), "utf8");
    const js = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const dir = await mkdtemp(path.join(tmpdir(), "btc-eth-etf-week-"));
    const file = path.join(dir, "week.mjs");
    await writeFile(file, js);
    weekModule = import(pathToFileURL(file).href);
  }
  return weekModule;
}

function isNyseSession(weekLib, date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6 && !weekLib.isNyseHoliday(date);
}

function sessionSummary(fill) {
  return {
    date: fill?.date || null,
    complete: Boolean(fill?.complete),
    missingTickers: fill?.missingTickers || [],
    totalReady: Boolean(fill?.totalReady),
  };
}

async function evaluateShare(dryRun) {
  const farside = await loadFarsideModule();
  const [btcResult, ethResult] = await Promise.all([
    farside.fetchEtfFlows("BTC"),
    farside.fetchEtfFlows("ETH"),
  ]);
  if (!btcResult?.ok) throw new Error(btcResult?.message || "BTC Farside fetch failed.");
  if (!ethResult?.ok) throw new Error(ethResult?.message || "ETH Farside fetch failed.");
  const weekLib = await loadWeekModule();
  const now = new Date();
  const btcSessions = farside.assessEtfSessions(btcResult.data.rows);
  const ethSessions = farside.assessEtfSessions(ethResult.data.rows);
  const posts = await readPostState(statePath);
  const recordedSkips = await readSkippedDates(statePath);
  const decision = selectDailyEtfSession({
    btcSessions,
    ethSessions,
    dryRun,
    posts,
    recordedSkips,
    today: weekLib.nyDate(now),
    isTradingDay: (date) => isNyseSession(weekLib, date),
  });
  const tbitRow = (btcResult.data.rows || []).find(
    (row) => row && row.date === decision.date && row.ticker === "TBIT" && !row.isTotal,
  );
  const tbitSource = tbitRow?.source === "21shares" ? "21shares" : null;
  return { dryRun, btcSessions, ethSessions, decision, tbitSource };
}

async function persistSkips(decision) {
  if (!decision?.proceed || !decision.skippedDates?.length) return;
  const saved = await recordSkippedDates(statePath, decision.skippedDates);
  console.log(`Marked skipped ETF sessions: ${saved.join(", ")}`);
}

async function writeGithubProceed(proceed) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  await appendFile(output, `proceed=${proceed ? "true" : "false"}\n`);
}

async function writeSkipArtifact(share) {
  await mkdir(outDir, { recursive: true });
  const result = {
    dryRun: share.dryRun,
    posted: false,
    skipped: true,
    reason: share.decision.reason,
    noNewSession: share.decision.noNewSession,
    date: share.decision.date,
    message: share.decision.message,
    skippedDates: share.decision.skippedDates || [],
    tbitSource: share.tbitSource || null,
    btc: sessionSummary((share.btcSessions || []).find((row) => row?.date === share.decision.date)),
    eth: sessionSummary((share.ethSessions || []).find((row) => row?.date === share.decision.date)),
  };
  await writeFile(path.join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

async function loadCaptionBuilder() {
  const source = await readFile(path.join(root, "lib/onchain/btcEthEtfCaption.ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const dir = await mkdtemp(path.join(tmpdir(), "btc-eth-etf-caption-"));
  const file = path.join(dir, "caption.mjs");
  await writeFile(file, js);
  return import(pathToFileURL(file).href);
}

function refreshSecret() {
  if (!process.env.ONCHAIN_REFRESH_SECRET && !process.env.CRON_SECRET) {
    process.env.ONCHAIN_REFRESH_SECRET = `gha-local-${process.pid}`;
  }
  return process.env.ONCHAIN_REFRESH_SECRET || process.env.CRON_SECRET;
}

async function waitForServer(child) {
  const readyUrl = `${base}/api/charts/${datasetSlug}?period=daily`;
  const deadline = Date.now() + 180_000;
  let lastError = "server did not respond";
  while (Date.now() < deadline) {
    if (child.exitCode != null) {
      throw new Error(`Next.js exited early with code ${child.exitCode}.`);
    }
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

async function refreshCombinedDaily(secret) {
  const response = await fetch(
    `${base}/api/admin/onchain/refresh/${datasetSlug}?period=daily`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    },
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || payload?.message || `Refresh failed with HTTP ${response.status}.`);
  }
  return payload;
}

function assertPublishable(snapshot) {
  if (!snapshot || snapshot.datasetSlug !== datasetSlug) {
    throw new Error("Snapshot is not the combined BTC+ETH ETF daily Flowboard.");
  }
  if (snapshot.metadata?.view !== "daily" || snapshot.metadata?.layout !== "btc-eth-split") {
    throw new Error("Snapshot is not the daily split Flowboard.");
  }
  const skip = notFreshMessage(snapshot);
  if (skip) return skip;
  const btcDate = snapshot.metadata?.latestCompletedDate;
  const ethDate = snapshot.metadata?.ethLatestCompletedDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(btcDate || "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(ethDate || ""))) {
    throw new Error("Combined ETF snapshot is missing completed BTC and ETH dates.");
  }
  if (btcDate !== ethDate) {
    throw new Error(`BTC completed date ${btcDate} does not match ETH completed date ${ethDate}.`);
  }
  const cards = snapshot.series?.cards || [];
  for (const asset of ["BTC", "ETH"]) {
    const panel = cards.find((row) => row?.asset === asset);
    if (!panel?.issuers?.length || !panel?.largest?.ticker || !panel?.formattedNet || !panel?.formattedCumulative) {
      throw new Error(`Combined ETF snapshot is missing the ${asset} panel.`);
    }
    if (panel.date !== btcDate) {
      throw new Error(`${asset} panel date ${panel.date} does not match ${btcDate}.`);
    }
  }
}

async function captureCard(pageUrl) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1536, height: 1024 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto(pageUrl, { waitUntil: "networkidle", timeout: 120_000 });
    const card = page.locator("[data-capture='share-card']");
    await card.waitFor({ state: "visible", timeout: 30_000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((img) =>
          img.decode?.().catch(() => {}) ?? Promise.resolve(),
        ),
      );
    });
    const fit = await page.evaluate(() => {
      function clipReason(el) {
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return "empty";
        if (el.scrollWidth > el.clientWidth + 1) return "self";
        let parent = el.parentElement;
        while (parent && parent !== document.body) {
          const style = getComputedStyle(parent);
          const clips = /hidden|clip|scroll|auto/.test(
            `${style.overflow} ${style.overflowX} ${style.overflowY}`,
          );
          const parentRect = parent.getBoundingClientRect();
          if (
            clips &&
            (rect.right > parentRect.right + 1.5 ||
              rect.left < parentRect.left - 1.5 ||
              rect.bottom > parentRect.bottom + 1.5)
          ) {
            return "parent";
          }
          parent = parent.parentElement;
        }
        return null;
      }
      let logoOverlap = 0;
      for (const panel of document.querySelectorAll("[data-asset]")) {
        const hero = panel.querySelector("[data-hero-flow]");
        const logo = panel.querySelector("svg");
        if (!hero || !logo) continue;
        const h = hero.getBoundingClientRect();
        const c = logo.getBoundingClientRect();
        const overlap = Math.min(h.right, c.right) - Math.max(h.left, c.left);
        if (overlap > logoOverlap) logoOverlap = overlap;
      }
      const values = [...document.querySelectorAll("[data-hero-flow], [data-chip], [data-issuer-flow]")].map(
        (el) => ({
          text: (el.textContent || "").replace(/\s+/g, " ").trim(),
          clipped: clipReason(el),
        }),
      );
      const assets = [...document.querySelectorAll("[data-asset]")].map((el) => el.getAttribute("data-asset"));
      return { values, logoOverlap, assets };
    });
    if (!fit.assets.includes("BTC") || !fit.assets.includes("ETH")) {
      throw new Error(`Split card is missing a BTC or ETH panel: ${JSON.stringify(fit.assets)}`);
    }
    const overflow = fit.values.filter((item) => item.clipped || !item.text || /…/.test(item.text));
    if (overflow.length || fit.logoOverlap > 2) {
      throw new Error(`Flowboard values do not fit the share card: ${JSON.stringify(fit)}`);
    }
    const box = await card.boundingBox();
    if (!box) throw new Error("Share card bounding box is missing.");
    if (Math.abs(box.width - 1536) > 1 || Math.abs(box.height - 1024) > 1) {
      throw new Error(`Share card measured ${box.width}×${box.height}; expected 1536×1024.`);
    }
    const png = await page.screenshot({
      type: "png",
      animations: "disabled",
      caret: "hide",
      clip: { x: box.x, y: box.y, width: 1536, height: 1024 },
    });
    const dims = pngSize(png);
    const pngWidth = 1536 * 2;
    const pngHeight = 1024 * 2;
    if (dims.width !== pngWidth || dims.height !== pngHeight) {
      throw new Error(`PNG is ${dims.width}×${dims.height}; expected ${pngWidth}×${pngHeight}.`);
    }
    if (png.length > 5 * 1024 * 1024) {
      throw new Error(`PNG is ${png.length} bytes; X's image limit is 5 MB.`);
    }
    return { png, dims, values: fit.values };
  } finally {
    await browser.close();
  }
}

async function main() {
  const dryRun = !livePostRequested();
  if (preview && !dryRun) {
    throw new Error("Refusing to post a preview fixture. Unset CAPTURE_PREVIEW for a live post.");
  }
  if (preview) {
    throw new Error("Combined ETF daily capture has no preview fixture. Unset CAPTURE_PREVIEW.");
  }
  const share = await evaluateShare(dryRun);
  await persistSkips(share.decision);
  if (preflightOnly) {
    await writeGithubProceed(share.decision.proceed);
    if (!share.decision.proceed) await writeSkipArtifact(share);
    console.log(share.decision.message);
    console.log(JSON.stringify({ preflight: true, ...share.decision, dryRun }, null, 2));
    return;
  }
  if (!share.decision.proceed) {
    const skipped = await writeSkipArtifact(share);
    console.log(share.decision.message);
    console.log(JSON.stringify(skipped, null, 2));
    return;
  }
  const publishSecretProvided = Boolean(process.env.ONCHAIN_PUBLISH_SECRET);
  if (!publishSecretProvided) {
    process.env.ONCHAIN_PUBLISH_SECRET = `local-${process.pid}`;
  }
  const secret = refreshSecret();
  process.env.ETF_DAILY_SESSION = share.decision.date;
  await mkdir(outDir, { recursive: true });
  const child = startServer();
  try {
    await waitForServer(child);
    const refreshed = await refreshCombinedDaily(secret);
    const refreshSkip = notFreshMessage(refreshed);
    if (refreshSkip) {
      await writeNotFreshSkip(outDir, refreshSkip, { dryRun });
      return;
    }
    const chartUrl = `${base}/api/charts/${datasetSlug}?period=daily`;
    const chartResponse = await fetch(chartUrl);
    const snapshot = await chartResponse.json().catch(() => null);
    if (!chartResponse.ok) {
      throw new Error(snapshot?.error || `Chart fetch failed with HTTP ${chartResponse.status}.`);
    }
    const notFresh = assertPublishable(snapshot);
    if (typeof notFresh === "string") {
      await writeNotFreshSkip(outDir, notFresh, { dryRun, date: share.decision.date });
      return;
    }
    if (
      snapshot.metadata.latestCompletedDate !== share.decision.date ||
      snapshot.metadata.ethLatestCompletedDate !== share.decision.date
    ) {
      throw new Error(
        `Combined snapshot date ${snapshot.metadata.latestCompletedDate} / ${snapshot.metadata.ethLatestCompletedDate} does not match the filled Farside session ${share.decision.date}.`,
      );
    }
    const { buildBtcEthEtfDailyCaption } = await loadCaptionBuilder();
    const caption = buildBtcEthEtfDailyCaption(snapshot);
    const pageUrl = `${base}/onchain/${datasetSlug}?period=daily&capture=1`;
    const captured = await captureCard(pageUrl);
    const pngPath = path.join(outDir, "btc-eth-etf-daily.png");
    const captionPath = path.join(outDir, "caption.txt");
    const resultPath = path.join(outDir, "result.json");
    await writeFile(pngPath, captured.png);
    await writeFile(captionPath, `${caption}\n`);
    const result = {
      dryRun,
      posted: false,
      skipped: false,
      reason: null,
      date: snapshot.metadata.latestCompletedDate,
      ethDate: snapshot.metadata.ethLatestCompletedDate,
      skippedDates: share.decision.skippedDates || [],
      tbitSource: share.tbitSource || null,
      caption,
      values: captured.values,
      image: {
        path: "btc-eth-etf-daily.png",
        width: captured.dims.width,
        height: captured.dims.height,
        bytes: captured.png.length,
      },
      preview: null,
    };

    if (!dryRun) {
      const oauth1Ready = [
        "X_CONSUMER_KEY",
        "X_CONSUMER_SECRET",
        "X_ACCESS_TOKEN",
        "X_ACCESS_TOKEN_SECRET",
      ].every((name) => String(process.env[name] || "").trim());
      if (!publishSecretProvided || !oauth1Ready) {
        throw new Error(
          "Refusing to post: set ONCHAIN_PUBLISH_SECRET and the @OnchainVis OAuth 1.0a secrets X_CONSUMER_KEY, X_CONSUMER_SECRET, X_ACCESS_TOKEN, and X_ACCESS_TOKEN_SECRET, with X_DRY_RUN=false. X_USER_ACCESS_TOKEN is not used.",
        );
      }
      const publish = await fetch(`${base}/api/x/publish-btc-eth-etf-daily`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${process.env.ONCHAIN_PUBLISH_SECRET}`,
        },
        body: JSON.stringify({
          date: snapshot.metadata.latestCompletedDate,
          imageDataUrl: `data:image/png;base64,${captured.png.toString("base64")}`,
        }),
      });
      const payload = await publish.json().catch(() => ({}));
      if (!publish.ok || !payload?.success) {
        throw new Error(payload?.error?.message || `Publish route failed with HTTP ${publish.status}.`);
      }
      if (payload.dryRun) {
        throw new Error("Publish route stayed in dry-run. Set X_DRY_RUN=false on the server process.");
      }
      result.posted = true;
      result.postId = payload.postId;
      result.postUrl = payload.postUrl;
      result.duplicate = Boolean(payload.duplicate);
    }

    await recordShare(statePath, {
      date: result.date,
      mode: dryRun ? "dry-run" : "live",
      at: new Date().toISOString(),
      postId: result.postId || null,
      postUrl: result.postUrl || null,
      source: share.tbitSource ? { tbit: share.tbitSource } : undefined,
    });
    result.shareRecorded = true;
    await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
    console.log(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          posted: result.posted,
          date: result.date,
          image: result.image,
          captionPath: "artifacts/x-btc-eth-etf-daily/caption.txt",
        },
        null,
        2,
      ),
    );
  } catch (error) {
    const logPath = path.join(outDir, "server.log");
    await writeFile(logPath, child.logText()).catch(() => {});
    throw error;
  } finally {
    if (child.exitCode == null) child.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
