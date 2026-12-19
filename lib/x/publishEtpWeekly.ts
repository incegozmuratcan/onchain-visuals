import crypto from "crypto";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { buildChartSnapshot } from "@/lib/onchainData";
import { buildAltcoinEtpWeeklyCaption } from "@/lib/onchain/altcoinEtpWeeklyCaption";
import { buildEuBtcEthEtpWeeklyCaption } from "@/lib/onchain/euBtcEthEtpWeeklyCaption";
import { oauth1AuthorizationHeader, type OAuth1Credentials } from "@/lib/x/oauth1";
import { openLiveXPost } from "@/lib/x/postLedger";
import { XPublishError, fetchX, settleLivePostFailure } from "@/lib/x/publishFailure";
import { coinsharesFlowsStatus, latestCompletedWeek } from "../../scripts/etp/altcoin.mjs";
import { loadDocs } from "../../scripts/etp/store.mjs";

const EXPECTED_WIDTH = 1536 * 2;
const X_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const SPEC = {
  "eu-btc-eth": {
    slug: "eu-btc-eth-etp-weekly-flowboard",
    layout: "eu-btc-eth-etp-weekly",
    fileName: "eu-btc-eth-etp-weekly.png",
    expectedHeight: 1134 * 2,
  },
  altcoin: {
    slug: "altcoin-etp-flowboard",
    layout: "altcoin-etp-weekly",
    fileName: "altcoin-etp-weekly.png",
    expectedHeight: 1556 * 2,
  },
} as const;

type Kind = keyof typeof SPEC;

type PublishErrorCode =
  | "unauthorized"
  | "bad_request"
  | "data_validation_failed"
  | "render_validation_failed"
  | "missing_x_credentials"
  | "x_media_upload_failed"
  | "x_post_failed";

const publishedByWeek = new Map<string, { postId: string; postUrl: string; imageHash: string; publishedAt: string }>();

function jsonError(status: number, code: PublishErrorCode, message: string) {
  return NextResponse.json({ success: false, error: { code, message } }, { status });
}

function readEnv(name: string) {
  const value = globalThis.process?.env?.[name];
  return typeof value === "string" ? value : "";
}

function isLivePostEnabled() {
  const value = readEnv("X_DRY_RUN").trim().toLowerCase();
  return value === "false" || value === "0" || value === "off";
}

function oauth1Credentials(): OAuth1Credentials | null {
  const consumerKey = readEnv("X_CONSUMER_KEY").trim();
  const consumerSecret = readEnv("X_CONSUMER_SECRET").trim();
  const accessToken = readEnv("X_ACCESS_TOKEN").trim();
  const accessTokenSecret = readEnv("X_ACCESS_TOKEN_SECRET").trim();
  if (!consumerKey || !consumerSecret || !accessToken || !accessTokenSecret) return null;
  return { consumerKey, consumerSecret, accessToken, accessTokenSecret };
}

function xAuthorization(method: string, url: string) {
  const credentials = oauth1Credentials();
  if (!credentials) throw new Error("Missing X OAuth 1.0a credentials.");
  return oauth1AuthorizationHeader(method, url, credentials);
}

function xFailureMessage(payload: any, action: string, status: number) {
  const detail =
    (typeof payload?.detail === "string" && payload.detail) ||
    (typeof payload?.title === "string" && payload.title) ||
    (typeof payload?.errors?.[0]?.message === "string" && payload.errors[0].message) ||
    "";
  return `${action} failed with HTTP ${status}${detail ? `: ${detail}` : ""}.`;
}

function timingSafeEqualText(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function authorize(request: NextRequest) {
  const expected = readEnv("ONCHAIN_PUBLISH_SECRET");
  if (!expected) return false;
  const raw = request.headers.get("authorization") || "";
  const token = raw.replace(/^Bearer\s+/i, "").trim();
  return Boolean(token) && timingSafeEqualText(token, expected);
}

function decodePngDataUrl(dataUrl: unknown) {
  if (typeof dataUrl !== "string") throw new Error("imageDataUrl is required.");
  const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error("imageDataUrl must be a PNG data URL.");
  return Buffer.from(match[1], "base64");
}

function pngDimensions(buffer: Buffer) {
  const signature = "89504e470d0a1a0a";
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== signature) {
    throw new Error("Uploaded image is not a valid PNG.");
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function captionFor(kind: Kind, snapshot: any, weekStart: string) {
  const spec = SPEC[kind];
  if (!snapshot || snapshot.datasetSlug !== spec.slug) throw new Error("Snapshot is not this ETP weekly card.");
  if (snapshot.metadata?.layout !== spec.layout) throw new Error("Snapshot layout does not match this ETP card.");
  if (snapshot.status !== "active" || snapshot.freshness?.status !== "fresh") {
    throw new Error("ETP weekly data is not in a publishable active/fresh state.");
  }
  if (snapshot.metadata?.weekStart !== weekStart) {
    throw new Error(`Requested week ${weekStart} does not match snapshot week ${snapshot.metadata?.weekStart}.`);
  }
  const board = snapshot.series?.cards?.[0];
  if (!board) throw new Error("ETP weekly snapshot has no card.");
  if (kind === "altcoin") {
    const docs = await loadDocs(path.join(process.cwd(), "data", "etp"));
    const status = coinsharesFlowsStatus(docs, latestCompletedWeek(new Date()));
    if (!status.ok) throw new Error(status.reason || "CoinShares altcoin flows cannot be computed.");
    if (!board.rows?.length) throw new Error("Altcoin ETP card has no rows.");
    return buildAltcoinEtpWeeklyCaption(board);
  }
  const assets = (board.panels || []).map((panel: any) => panel.asset);
  if (!assets.includes("BTC") || !assets.includes("ETH")) throw new Error("EU card is missing a BTC or ETH panel.");
  return buildEuBtcEthEtpWeeklyCaption(board);
}

async function uploadMediaToX(buffer: Buffer, fileName: string) {
  const url = "https://api.x.com/2/media/upload";
  const form = new FormData();
  form.set("media_category", "tweet_image");
  form.set("media_type", "image/png");
  const mediaBytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  form.set("media", new Blob([mediaBytes], { type: "image/png" }), fileName);
  const payload = await fetchX(
    "media",
    "X media upload",
    url,
    { method: "POST", headers: { Authorization: xAuthorization("POST", url) }, body: form },
    xFailureMessage,
  );
  const mediaId = payload?.data?.id || payload?.media_id_string || payload?.media_id;
  if (!mediaId) throw new XPublishError("media", "X media upload response did not include a media id.");
  return String(mediaId);
}

async function createTweet(mediaId: string, text: string) {
  const url = "https://api.x.com/2/tweets";
  const payload = await fetchX(
    "tweet",
    "X post creation",
    url,
    {
      method: "POST",
      headers: { Authorization: xAuthorization("POST", url), "Content-Type": "application/json" },
      body: JSON.stringify({ text, media: { media_ids: [mediaId] } }),
    },
    xFailureMessage,
  );
  const postId = payload?.data?.id;
  if (!postId) throw new XPublishError("tweet", "X post response did not include a post id.");
  return String(postId);
}

export async function publishEtpWeeklyCard(request: NextRequest, kind: Kind) {
  if (process.env.VERCEL) return new NextResponse(null, { status: 404 });
  if (!authorize(request)) return jsonError(401, "unauthorized", "Unauthorized publish request.");
  const spec = SPEC[kind];
  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "bad_request", "Request body must be JSON.");
  }
  const weekStart = String(body?.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return jsonError(400, "bad_request", "A YYYY-MM-DD week start is required.");

  let tweetText = "";
  try {
    const snapshot = await buildChartSnapshot(spec.slug, "weekly");
    tweetText = await captionFor(kind, snapshot, weekStart);
  } catch (error) {
    return jsonError(422, "data_validation_failed", error instanceof Error ? error.message : "ETP data validation failed.");
  }
  if (/DEMO/i.test(tweetText)) return jsonError(422, "data_validation_failed", "Caption must not contain DEMO.");

  let imageBuffer: Buffer;
  let dims: { width: number; height: number };
  try {
    imageBuffer = decodePngDataUrl(body?.imageDataUrl);
    dims = pngDimensions(imageBuffer);
    if (dims.width !== EXPECTED_WIDTH || dims.height !== spec.expectedHeight) {
      throw new Error(`PNG dimensions were ${dims.width}x${dims.height}; expected ${EXPECTED_WIDTH}x${spec.expectedHeight}.`);
    }
    if (imageBuffer.length > X_IMAGE_MAX_BYTES) throw new Error(`PNG is ${imageBuffer.length} bytes; X's image limit is 5 MB.`);
  } catch (error) {
    return jsonError(422, "render_validation_failed", error instanceof Error ? error.message : "PNG validation failed.");
  }

  const imageHash = crypto.createHash("sha256").update(imageBuffer).digest("hex");
  const key = `${kind}:${weekStart}`;
  const existing = publishedByWeek.get(key);
  if (existing) {
    return NextResponse.json({
      success: true,
      duplicate: true,
      dryRun: !isLivePostEnabled(),
      tweetText,
      postId: existing.postId,
      postUrl: existing.postUrl,
      image: { width: dims.width, height: dims.height, sha256: imageHash },
    });
  }
  if (!isLivePostEnabled()) {
    return NextResponse.json({
      success: true,
      dryRun: true,
      tweetText,
      postId: null,
      postUrl: null,
      image: { width: dims.width, height: dims.height, bytes: imageBuffer.length, sha256: imageHash },
    });
  }

  const ledger = await openLiveXPost(spec.slug, weekStart);
  if (ledger.outcome === "duplicate") {
    return NextResponse.json({
      success: true,
      duplicate: true,
      dryRun: false,
      tweetText,
      postId: ledger.postId,
      postUrl: ledger.postUrl,
      image: { width: dims.width, height: dims.height, sha256: imageHash },
    });
  }
  if (ledger.outcome === "in_progress" || ledger.outcome === "uncertain") {
    return jsonError(409, "x_post_failed", ledger.outcome === "uncertain"
      ? "A previous publish attempt may have posted. Check X before retrying."
      : "A live publish for this dataset and date is already in progress.");
  }
  if (!oauth1Credentials()) {
    await ledger.release();
    return jsonError(500, "missing_x_credentials", "Missing OAuth 1.0a credentials for @OnchainVis.");
  }
  try {
    const mediaId = await uploadMediaToX(imageBuffer, spec.fileName);
    const postId = await createTweet(mediaId, tweetText);
    const postUrl = `https://x.com/OnchainVis/status/${postId}`;
    publishedByWeek.set(key, { postId, postUrl, imageHash, publishedAt: new Date().toISOString() });
    await ledger.record(postId, postUrl);
    return NextResponse.json({
      success: true,
      dryRun: false,
      tweetText,
      postId,
      postUrl,
      image: { width: dims.width, height: dims.height, sha256: imageHash },
    });
  } catch (error) {
    const settled = await settleLivePostFailure(ledger, error);
    return jsonError(settled.status, settled.code, settled.message);
  }
}
