/**
 * Free readers for treasury mints and burns.
 * Etherscan V2 covers Ethereum, Polygon, and Arbitrum (chainid 42161). Tronscan covers Tron USDT (instant and daily), with TronGrid as fallback. Helius covers Solana.
 * API keys are read from the environment and are never written to errors or logs.
 * One source failing leaves its cursor in place and does not stop the others.
 */
import {
  ARBITRUM_USDT0_SAFE,
  INSTANT_CHAINS,
  SOLANA_USDT_AUTHORITY,
  TOKEN_CONTRACTS,
  TOPICS,
  TREASURY_MINTERS,
  TREASURIES,
  parseEvmLog,
  parseHeliusTransaction,
  parseTronEvent,
  thresholdUsd,
  utcDayBounds,
} from "./rules.mjs";

const ETHERSCAN = "https://api.etherscan.io/v2/api";
const TRONGRID = "https://api.trongrid.io/v1/contracts";
const TRONSCAN = "https://apilist.tronscanapi.com/api/contracts/smart-contract-triggers-batch";
const HELIUS = "https://api.helius.xyz/v0/addresses";

// One queue per host. Etherscan's free tier allows 3 calls/sec, shared by Ethereum, Polygon, and Arbitrum.
// Tronscan's keyless tier is 3/sec and then suspends, so the key is always sent and calls stay ~400ms apart.
const HOST_MIN_GAP_MS = {
  "api.etherscan.io": 400,
  "apilist.tronscanapi.com": 400,
  "api.trongrid.io": 350,
  "api.helius.xyz": 250,
};
const ETHERSCAN_RETRY_WAIT_MS = 1500;
const RATE_LIMIT_BACKOFF_MS = [1500, 3000];
const RATE_LIMIT_RETRIES = 2;

const CHAIN_ID = { ethereum: 1, polygon: 137, arbitrum: 42161 };
const MAX_BLOCKS = { ethereum: 2000, polygon: 5000, arbitrum: 5000 };
const ZERO_TOPIC = `0x${"0".repeat(64)}`;
const BLOCK_OVERLAP = 20;
const TRON_OVERLAP_MS = 2 * 60 * 1000;
const HELIUS_PAGES = 5;

export function requiredSecretNames() {
  return ["ETHERSCAN_API_KEY", "TRONGRID_API_KEY", "HELIUS_API_KEY"];
}

export function readSecrets(env = process.env) {
  const etherscan = String(env.ETHERSCAN_API_KEY || "").trim();
  const tron = String(env.TRONGRID_API_KEY || env.TRON_PRO_API_KEY || "").trim();
  const tronscan = String(env.TRONSCAN_API_KEY || "").trim();
  const helius = String(env.HELIUS_API_KEY || "").trim();
  const missing = [];
  if (!etherscan) missing.push("ETHERSCAN_API_KEY");
  if (!tron) missing.push("TRONGRID_API_KEY");
  if (!helius) missing.push("HELIUS_API_KEY");
  return { etherscan, tron, tronscan, helius, missing };
}

export function redactUrl(value) {
  try {
    const url = new URL(value);
    for (const key of ["apikey", "api-key", "api_key", "key"]) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return "[url]";
  }
}

function defaultEtherscanPace() {
  return {
    minGapMs: HOST_MIN_GAP_MS["api.etherscan.io"],
    retryWaitMs: ETHERSCAN_RETRY_WAIT_MS,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    fetch: (...args) => globalThis.fetch(...args),
  };
}

let etherscanPace = defaultEtherscanPace();
const requestLanes = new Map();

/** Replace the shared gap, retry wait, clock, or fetch for every mint/burn host. Call with no argument to restore the defaults. */
export function setEtherscanPace(overrides) {
  etherscanPace = { ...defaultEtherscanPace(), ...(overrides || {}) };
  requestLanes.clear();
}

function isEtherscanRateLimit(payload) {
  if (!payload || typeof payload !== "object") return false;
  const statusError = payload.status === "0";
  const rpcError = payload.error != null;
  if (!statusError && !rpcError) return false;
  const error = payload.error;
  const parts = [payload.message, payload.result];
  if (error && typeof error === "object") parts.push(error.message, error.result);
  else parts.push(error);
  const text = parts
    .filter((part) => part != null && typeof part !== "object")
    .map(String)
    .join(" ");
  return /max calls per sec|rate limit/i.test(text);
}

function providerRateLimitText(payload) {
  if (typeof payload === "string") return payload;
  if (!payload || typeof payload !== "object") return "";
  const error = payload.error;
  const parts = [payload.message, payload.result, payload.Error, payload.error_message];
  if (error && typeof error === "object") parts.push(error.message, error.result);
  else parts.push(error);
  return parts
    .filter((part) => part != null && typeof part !== "object")
    .map(String)
    .join(" ");
}

function isProviderRateLimit(payload) {
  return /max calls per sec|rate limit|too many requests|request rate exceeded/i.test(providerRateLimitText(payload));
}

function headerValue(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === "function") {
    const value = headers.get(name);
    return value == null ? undefined : value;
  }
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}

function retryAfterMs(response, attempt) {
  const header = headerValue(response?.headers, "retry-after");
  if (header != null && String(header).trim() !== "") {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
    const when = Date.parse(String(header));
    if (Number.isFinite(when)) return Math.max(0, when - etherscanPace.now());
  }
  return RATE_LIMIT_BACKOFF_MS[Math.min(attempt, RATE_LIMIT_BACKOFF_MS.length - 1)];
}

const SNIPPET_MAX = 300;

function headerEntries(headers) {
  if (!headers) return [];
  if (typeof headers.entries === "function") return [...headers.entries()];
  return Object.entries(headers);
}

function collectSecrets(url, init) {
  const secrets = [];
  try {
    const parsed = new URL(url);
    for (const [name, value] of parsed.searchParams) {
      if (value && /api[_-]?key|^key$|token|secret/i.test(name)) secrets.push(value);
    }
  } catch {
    // A failed parse has no query secret to strip.
  }
  for (const [name, value] of headerEntries(init?.headers)) {
    if (value && /api|key|auth|token|secret/i.test(String(name))) secrets.push(String(value));
  }
  return [...new Set(secrets)].filter((secret) => secret.length >= 8);
}

function redactSnippet(value, secrets = []) {
  let text = String(value ?? "").replace(/\s+/g, " ").trim();
  const needles = [];
  for (const secret of secrets) {
    needles.push(secret);
    try {
      const encoded = encodeURIComponent(secret);
      if (encoded && encoded !== secret) needles.push(encoded);
    } catch {
      // The plain secret is still removed below.
    }
  }
  for (const needle of needles.sort((left, right) => right.length - left.length)) {
    text = text.split(needle).join("[redacted]");
  }
  text = text.replace(/\bBearer\s+\S+/gi, "Bearer [redacted]");
  text = text.replace(
    /((?:api[_-]?key|apikey|tron-pro-api-key|authorization|access[_-]?token|secret)["']?\s*[:=]\s*["']?)[^\s"',}&]+/gi,
    "$1[redacted]",
  );
  if (text.length > SNIPPET_MAX) text = `${text.slice(0, SNIPPET_MAX - 1)}…`;
  return text;
}

function responseText(payload, text) {
  if (text) return String(text);
  if (payload == null) return "";
  return typeof payload === "string" ? payload : JSON.stringify(payload);
}

function logFailedResponse(url, init, response, payload, text, extraSecrets = []) {
  const secrets = [...collectSecrets(url, init), ...extraSecrets].filter((secret) => secret && String(secret).length >= 8);
  const snippet = redactSnippet(responseText(payload, text), secrets);
  const retryAfter = headerValue(response?.headers, "retry-after");
  const parts = [`Mint/burn HTTP ${response?.status ?? "?"} for ${redactUrl(url)}.`];
  if (retryAfter != null && String(retryAfter).trim() !== "") parts.push(`Retry-After: ${String(retryAfter).trim()}.`);
  if (snippet) parts.push(`Body: ${snippet}`);
  console.warn(parts.join(" "));
}

function httpError(url, status) {
  const error = new Error(`Mint/burn request failed for ${redactUrl(url)} with HTTP ${status}.`);
  error.status = status;
  return error;
}

function gapMs(host) {
  if (host === "api.etherscan.io") return etherscanPace.minGapMs;
  return HOST_MIN_GAP_MS[host] ?? 0;
}

function laneFor(host) {
  let lane = requestLanes.get(host);
  if (!lane) {
    lane = { nextAt: 0, queue: Promise.resolve() };
    requestLanes.set(host, lane);
  }
  return lane;
}

async function waitForSlot(url) {
  const host = new URL(url).host;
  const lane = laneFor(host);
  const gap = gapMs(host);
  const ticket = lane.queue.then(async () => {
    const wait = Math.max(0, lane.nextAt - etherscanPace.now());
    if (wait > 0) await etherscanPace.sleep(wait);
    lane.nextAt = etherscanPace.now() + gap;
  });
  lane.queue = ticket.then(() => {}, () => {});
  await ticket;
}

async function fetchPayload(url, init) {
  let response;
  try {
    response = await etherscanPace.fetch(url, init);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "request failed";
    throw new Error(`Mint/burn request failed for ${redactUrl(url)}: ${detail}`);
  }
  if (typeof response?.text === "function") {
    const text = String(await response.text().catch(() => "") ?? "");
    if (!text) return { response, payload: null, text: "" };
    try {
      return { response, payload: JSON.parse(text), text };
    } catch {
      return { response, payload: null, text };
    }
  }
  const payload = typeof response?.json === "function" ? await response.json().catch(() => null) : null;
  return { response, payload, text: responseText(payload, "") };
}

async function getJson(url, init, options = {}) {
  const retries = Number.isInteger(options.retries) ? options.retries : RATE_LIMIT_RETRIES;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    await waitForSlot(url);
    const { response, payload, text } = await fetchPayload(url, init);
    const limited = response.status === 429 || isProviderRateLimit(payload);
    if (limited && attempt < retries) {
      await etherscanPace.sleep(retryAfterMs(response, attempt));
      continue;
    }
    if (!response.ok || limited) {
      logFailedResponse(url, init, response, payload, text, options.secrets);
      const error = httpError(url, response.ok ? 429 : response.status);
      error.httpStatus = response.status;
      throw error;
    }
    return payload;
  }
}

async function tronGridJson(url, key) {
  const keyed = { headers: { "TRON-PRO-API-KEY": key, accept: "application/json" } };
  try {
    return await getJson(url, keyed, { secrets: [key] });
  } catch (error) {
    if (error?.httpStatus !== 429) throw error;
    console.warn(`TronGrid still returned HTTP 429 for ${redactUrl(url)} after retries with the API key. Trying once without TRON-PRO-API-KEY.`);
    return getJson(url, { headers: { accept: "application/json" } }, { retries: 0, secrets: [key] });
  }
}

async function etherscan(params, key) {
  const url = new URL(ETHERSCAN);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  url.searchParams.set("apikey", key);
  for (let attempt = 0; attempt <= RATE_LIMIT_RETRIES; attempt += 1) {
    await waitForSlot(url);
    const { response, payload, text } = await fetchPayload(url);
    const limited = response.status === 429 || isEtherscanRateLimit(payload);
    if (limited && attempt < RATE_LIMIT_RETRIES) {
      await etherscanPace.sleep(response.status === 429 ? retryAfterMs(response, attempt) : etherscanPace.retryWaitMs);
      continue;
    }
    if (!response.ok) {
      logFailedResponse(url, undefined, response, payload, text);
      throw httpError(url, response.status);
    }
    if (payload?.status === "0" && /no records/i.test(String(payload.message || payload.result || ""))) return [];
    if (payload?.status === "0" && typeof payload?.result === "string") {
      logFailedResponse(url, undefined, response, payload, text);
      throw new Error(`Etherscan ${params.action || params.module} failed: ${payload.result}`);
    }
    return payload?.result ?? payload;
  }
}

function hexBlock(value) {
  if (typeof value === "number") return value;
  const text = String(value || "");
  return text.startsWith("0x") ? Number(BigInt(text)) : Number(text);
}

async function headBlock(chain, key) {
  const result = await etherscan({ chainid: CHAIN_ID[chain], module: "proxy", action: "eth_blockNumber" }, key);
  const block = hexBlock(result);
  if (!Number.isFinite(block) || block <= 0) throw new Error(`Etherscan did not return a ${chain} block height.`);
  return block;
}

async function logs(chain, address, topic0, fromBlock, toBlock, key, extra = {}, options = {}) {
  const rows = [];
  for (let page = 1; page <= 10; page += 1) {
    const result = await etherscan({
      chainid: CHAIN_ID[chain],
      module: "logs",
      action: "getLogs",
      address,
      topic0,
      fromBlock,
      toBlock,
      page,
      offset: 1000,
      ...extra,
    }, key);
    if (!Array.isArray(result)) {
      if (options.strict) throw new Error(`Etherscan log page for ${chain} was not a list.`);
    }
    const batch = Array.isArray(result) ? result : [];
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  return rows;
}

async function scanEvm(chain, token, topics, cursor, key) {
  const head = await headBlock(chain, key);
  if (!cursor) return { cursor: { block: head, primed: false }, events: [] };
  const from = cursor.primed ? Math.max(0, Number(cursor.block) - BLOCK_OVERLAP) : Number(cursor.block) + 1;
  const to = Math.min(head, from + MAX_BLOCKS[chain]);
  if (to < from) return { cursor: { block: head, primed: Boolean(cursor.primed) }, events: [] };
  const address = TOKEN_CONTRACTS[chain][token];
  const events = [];
  for (const topic of topics) {
    const rows = await logs(chain, address, topic, from, to, key);
    for (const row of rows) {
      const event = parseEvmLog(chain, token, row);
      if (event) events.push(event);
    }
  }
  return { cursor: { block: to, primed: true }, events, behind: to < head };
}

export async function scanEthereumUsdt(cursor, key) {
  return scanEvm("ethereum", "USDT", [TOPICS.issue, TOPICS.redeem], cursor, key);
}

export async function scanEthereumUsdc(cursor, key) {
  return scanEvm("ethereum", "USDC", [TOPICS.mint, TOPICS.burn], cursor, key);
}

export async function scanPolygonUsdc(cursor, key) {
  return scanEvm("polygon", "USDC", [TOPICS.mint, TOPICS.burn], cursor, key);
}

export async function scanArbitrumUsdc(cursor, key) {
  return scanEvm("arbitrum", "USDC", [TOPICS.mint, TOPICS.burn], cursor, key);
}

async function evmTransaction(chain, hash, key) {
  const result = await etherscan({
    chainid: CHAIN_ID[chain],
    module: "proxy",
    action: "eth_getTransactionByHash",
    txhash: hash,
  }, key);
  if (!result?.from) throw new Error(`Etherscan did not return the ${chain} transaction.`);
  return {
    from: String(result.from).toLowerCase(),
    to: result.to ? String(result.to).toLowerCase() : null,
  };
}

// A Safe transaction is sent by an executor, so tx.from is that executor and tx.to is the Safe.
// Either address identifies Tether's Safe. The token counterparty stays in accounts so an OFT is still excluded.
function attributeUsdt0(event, tx) {
  const counterparty = event.kind === "mint" ? event.to : event.burner;
  const safe = String(tx.from || "").toLowerCase() === ARBITRUM_USDT0_SAFE || String(tx.to || "").toLowerCase() === ARBITRUM_USDT0_SAFE;
  const caller = safe ? ARBITRUM_USDT0_SAFE : tx.from;
  if (event.kind === "mint") event.minter = caller;
  if (event.kind === "burn") event.burner = caller;
  event.accounts = [tx.from, tx.to, counterparty].filter(Boolean);
  return event;
}

export async function scanArbitrumUsdt0(cursor, key) {
  const head = await headBlock("arbitrum", key);
  if (!cursor) return { cursor: { block: head, primed: false }, events: [] };
  const from = cursor.primed ? Math.max(0, Number(cursor.block) - BLOCK_OVERLAP) : Number(cursor.block) + 1;
  const to = Math.min(head, from + MAX_BLOCKS.arbitrum);
  if (to < from) return { cursor: { block: head, primed: Boolean(cursor.primed) }, events: [] };
  const address = TOKEN_CONTRACTS.arbitrum.USDT0;
  const threshold = thresholdUsd("arbitrum", "USDT0");
  const rows = [
    ...await logs("arbitrum", address, TOPICS.transfer, from, to, key, { topic1: ZERO_TOPIC, topic0_1_opr: "and" }),
    ...await logs("arbitrum", address, TOPICS.transfer, from, to, key, { topic2: ZERO_TOPIC, topic0_2_opr: "and" }),
  ];
  const events = [];
  for (const row of rows) {
    const event = parseEvmLog("arbitrum", "USDT0", row);
    if (!event || !(event.amountUsd >= threshold)) continue;
    const tx = await evmTransaction("arbitrum", event.txHash, key);
    attributeUsdt0(event, tx);
    if (event.minter === ARBITRUM_USDT0_SAFE || event.burner === ARBITRUM_USDT0_SAFE || event.accounts.includes(ARBITRUM_USDT0_SAFE)) {
      events.push(event);
    }
  }
  return { cursor: { block: to, primed: true }, events, behind: to < head };
}

async function readTrongridEvents(cursor, key) {
  const min = cursor.primed ? Number(cursor.timestampMs) - TRON_OVERLAP_MS : Number(cursor.timestampMs) + 1;
  const events = [];
  for (const name of ["Issue", "Redeem"]) {
    const url = new URL(`${TRONGRID}/${TOKEN_CONTRACTS.tron.USDT}/events`);
    url.searchParams.set("event_name", name);
    url.searchParams.set("only_confirmed", "true");
    url.searchParams.set("min_timestamp", String(Math.max(0, min)));
    url.searchParams.set("order_by", "block_timestamp,asc");
    url.searchParams.set("limit", "200");
    const payload = await tronGridJson(url, key);
    for (const row of payload?.data || []) {
      const event = parseTronEvent(row);
      if (event) events.push(event);
    }
  }
  return events;
}

function tronscanRequest(term, apiKey) {
  return {
    method: "POST",
    headers: {
      "TRON-PRO-API-KEY": apiKey,
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      contractAddress: TOKEN_CONTRACTS.tron.USDT,
      term,
    }),
  };
}

async function readTronscanEvents(cursor, apiKey) {
  const rows = [];
  for (const term of ["Issue", "Redeem"]) {
    const payload = await getJson(TRONSCAN, tronscanRequest(term, apiKey), { secrets: [apiKey] });
    const list = payload?.event_list;
    if (!Array.isArray(list)) throw new Error(`Tronscan ${term} response did not include event_list.`);
    rows.push(...list);
  }
  const cursorMs = Number(cursor.timestampMs);
  const seen = new Set();
  const fresh = [];
  for (const row of rows) {
    const timestampMs = Number(row?.block_timestamp);
    if (!(timestampMs > cursorMs)) continue;
    const id = String(row?.transaction_id || "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    fresh.push(row);
  }
  fresh.sort((left, right) => (
    Number(left.block_timestamp) - Number(right.block_timestamp)
    || String(left.transaction_id).localeCompare(String(right.transaction_id))
  ));
  const events = [];
  for (const row of fresh) {
    const event = parseTronEvent(row);
    if (event) events.push(event);
  }
  return events;
}

export async function scanTronUsdt(cursor, key, tronscanKey = "") {
  const now = Date.now();
  if (!cursor) return { cursor: { timestampMs: now, primed: false }, events: [] };
  const scanKey = String(tronscanKey || "").trim();
  if (scanKey) {
    try {
      const events = await readTronscanEvents(cursor, scanKey);
      console.log("Tron USDT scan used Tronscan.");
      return { cursor: { timestampMs: now, primed: true }, events };
    } catch (error) {
      const detail = error instanceof Error ? error.message : "request failed";
      console.warn(`Tronscan USDT scan failed; using TronGrid. ${redactSnippet(detail, [scanKey, key])}`);
    }
  }
  const events = await readTrongridEvents(cursor, key);
  console.log("Tron USDT scan used TronGrid.");
  return { cursor: { timestampMs: now, primed: true }, events };
}

async function heliusPage(address, before, key) {
  const url = new URL(`${HELIUS}/${address}/transactions`);
  url.searchParams.set("limit", "100");
  if (before) url.searchParams.set("before", before);
  url.searchParams.set("api-key", key);
  const payload = await getJson(url);
  return Array.isArray(payload) ? payload : [];
}

function solanaWatchAddress(token, role) {
  if (token === "USDT") return SOLANA_USDT_AUTHORITY;
  return role === "mint" ? TREASURY_MINTERS.solana : TREASURIES.solana;
}

export async function scanSolana(role, cursor, key, token = "USDC") {
  const address = solanaWatchAddress(token, role);
  const first = await heliusPage(address, null, key);
  if (!cursor) {
    const newest = first[0];
    return {
      cursor: newest
        ? { signature: newest.signature, timestampMs: Number(newest.timestamp) * 1000, primed: false }
        : { signature: null, timestampMs: Date.now(), primed: false },
      events: [],
    };
  }
  const events = [];
  let page = first;
  let before = null;
  let reached = !cursor.signature;
  let gap = false;
  for (let index = 0; index < HELIUS_PAGES && page.length; index += 1) {
    for (const tx of page) {
      if (cursor.signature && tx.signature === cursor.signature) {
        reached = true;
        break;
      }
      const timestampMs = Number(tx.timestamp) * 1000;
      if (!cursor.primed && timestampMs < Number(cursor.timestampMs)) continue;
      const event = parseHeliusTransaction(tx, role, token);
      if (event) events.push(event);
    }
    if (reached || page.length < 100) break;
    before = page[page.length - 1]?.signature;
    if (!before) break;
    page = await heliusPage(address, before, key);
  }
  if (cursor.signature && !reached) gap = true;
  const newest = first[0];
  return {
    cursor: newest
      ? { signature: newest.signature, timestampMs: Number(newest.timestamp) * 1000, primed: true }
      : { ...cursor, primed: true },
    events,
    gap,
  };
}

async function collectLogs(chain, address, topic0, fromBlock, toBlock, key, extra = {}, options = {}) {
  if (toBlock < fromBlock) return [];
  const rows = await logs(chain, address, topic0, fromBlock, toBlock, key, extra, options);
  if (rows.length >= 10_000 && toBlock > fromBlock) {
    const mid = Math.floor((fromBlock + toBlock) / 2);
    const left = await collectLogs(chain, address, topic0, fromBlock, mid, key, extra, options);
    const right = await collectLogs(chain, address, topic0, mid + 1, toBlock, key, extra, options);
    return [...left, ...right];
  }
  if (rows.length >= 10_000) throw new Error(`Etherscan log page for ${chain} is still truncated.`);
  return rows;
}

async function blockByTime(chain, timestampSec, closest, key) {
  const result = await etherscan({
    chainid: CHAIN_ID[chain],
    module: "block",
    action: "getblocknobytime",
    timestamp: timestampSec,
    closest,
  }, key);
  const block = hexBlock(result);
  if (!Number.isFinite(block) || block < 0) throw new Error(`Etherscan did not return a ${chain} block for that time.`);
  return block;
}

async function scanEvmDay(chain, token, topics, startMs, endMs, key, extraFor = () => ({}), options = {}) {
  const head = await headBlock(chain, key);
  const fromBlock = await blockByTime(chain, Math.floor(startMs / 1000), "after", key);
  const toBlock = await blockByTime(chain, Math.floor((endMs - 1000) / 1000), "before", key);
  if (toBlock > head) return { events: [], complete: false };
  if (toBlock < fromBlock) return { events: [], complete: true };
  const address = TOKEN_CONTRACTS[chain][token];
  const events = [];
  for (const topic of topics) {
    const rows = await collectLogs(chain, address, topic, fromBlock, toBlock, key, extraFor(topic), options);
    for (const row of rows) {
      const event = parseEvmLog(chain, token, row);
      if (event && event.timestampMs >= startMs && event.timestampMs < endMs) events.push(event);
    }
  }
  return { events, complete: true };
}

// USDT0 is an OFT. A zero-address Transfer is a mint or burn. Treasury issuance
// is a transaction sent by Tether's Safe or sent to that Safe by its executor.
// Bridge and OFT contracts stay excluded. There is no dollar threshold.
async function scanArbitrumUsdt0Day(startMs, endMs, key) {
  const head = await headBlock("arbitrum", key);
  const fromBlock = await blockByTime("arbitrum", Math.floor(startMs / 1000), "after", key);
  const toBlock = await blockByTime("arbitrum", Math.floor((endMs - 1000) / 1000), "before", key);
  if (toBlock > head) return { events: [], complete: false };
  if (toBlock < fromBlock) return { events: [], complete: true };
  const address = TOKEN_CONTRACTS.arbitrum.USDT0;
  const filters = [
    { topic1: ZERO_TOPIC, topic0_1_opr: "and" },
    { topic2: ZERO_TOPIC, topic0_2_opr: "and" },
  ];
  const events = [];
  const seen = new Set();
  for (const extra of filters) {
    const rows = await collectLogs("arbitrum", address, TOPICS.transfer, fromBlock, toBlock, key, extra, { strict: true });
    for (const row of rows) {
      const event = parseEvmLog("arbitrum", "USDT0", row);
      if (!event || event.timestampMs < startMs || event.timestampMs >= endMs || !(event.amountUsd > 0)) continue;
      const id = `${event.kind}:${String(event.txHash).toLowerCase()}:${row.logIndex ?? ""}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const tx = await evmTransaction("arbitrum", event.txHash, key);
      attributeUsdt0(event, tx);
      events.push(event);
    }
  }
  return { events, complete: true };
}

async function scanArbitrumDay(startMs, endMs, key) {
  const usdc = await scanEvmDay("arbitrum", "USDC", [TOPICS.mint, TOPICS.burn], startMs, endMs, key, () => ({}), { strict: true });
  if (!usdc.complete) return { events: usdc.events, complete: false };
  const usdt0 = await scanArbitrumUsdt0Day(startMs, endMs, key);
  return { events: [...usdc.events, ...usdt0.events], complete: usdt0.complete };
}

async function scanSolanaDay(startMs, endMs, key) {
  const events = [];
  let complete = true;
  const watches = [
    { address: TREASURY_MINTERS.solana, token: "USDC", roles: ["mint"] },
    { address: TREASURIES.solana, token: "USDC", roles: ["burn"] },
    { address: SOLANA_USDT_AUTHORITY, token: "USDT", roles: ["mint", "burn"] },
  ];
  for (const watch of watches) {
    let before = null;
    let covered = false;
    for (let page = 0; page < 40; page += 1) {
      const batch = await heliusPage(watch.address, before, key);
      if (!batch.length) {
        covered = true;
        break;
      }
      for (const tx of batch) {
        const timestampMs = Number(tx.timestamp) * 1000;
        if (timestampMs >= endMs || timestampMs < startMs) continue;
        for (const role of watch.roles) {
          const event = parseHeliusTransaction(tx, role, watch.token);
          if (event) events.push(event);
        }
      }
      const oldest = Number(batch[batch.length - 1]?.timestamp) * 1000;
      if (batch.length < 100 || oldest < startMs) {
        covered = true;
        break;
      }
      before = batch[batch.length - 1]?.signature;
      if (!before) break;
    }
    if (!covered) complete = false;
  }
  return { events, complete };
}

function dailyRows(payload, field, label) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(`${label} response did not include ${field}.`);
  }
  if (payload.success === false) throw new Error(`${label} response was not successful.`);
  for (const key of ["error", "Error", "error_message"]) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) throw new Error(`${label} response was not successful.`);
  }
  if (!Array.isArray(payload[field])) throw new Error(`${label} response did not include ${field}.`);
  return payload[field];
}

async function readTronscanDay(startMs, endMs, apiKey) {
  const events = [];
  const seen = new Set();
  for (const term of ["Issue", "Redeem"]) {
    const payload = await getJson(TRONSCAN, tronscanRequest(term, apiKey), { secrets: [apiKey] });
    const rows = dailyRows(payload, "event_list", `Tronscan ${term}`);
    for (const row of rows) {
      const event = parseTronEvent(row);
      if (!event || event.timestampMs < startMs || event.timestampMs >= endMs) continue;
      const id = event.txHash ? `${event.kind}:${event.txHash}` : "";
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      events.push(event);
    }
  }
  return events;
}

async function readTrongridDay(startMs, endMs, key) {
  const events = [];
  for (const name of ["Issue", "Redeem"]) {
    let fingerprint = "";
    let covered = false;
    for (let page = 0; page < 20; page += 1) {
      const url = new URL(`${TRONGRID}/${TOKEN_CONTRACTS.tron.USDT}/events`);
      url.searchParams.set("event_name", name);
      url.searchParams.set("only_confirmed", "true");
      url.searchParams.set("min_timestamp", String(startMs));
      url.searchParams.set("max_timestamp", String(endMs - 1));
      url.searchParams.set("order_by", "block_timestamp,asc");
      url.searchParams.set("limit", "200");
      if (fingerprint) url.searchParams.set("fingerprint", fingerprint);
      const payload = await tronGridJson(url, key);
      const rows = dailyRows(payload, "data", `TronGrid ${name}`);
      for (const row of rows) {
        const event = parseTronEvent(row);
        if (event && event.timestampMs >= startMs && event.timestampMs < endMs) events.push(event);
      }
      fingerprint = payload?.meta?.fingerprint || "";
      if (!fingerprint || rows.length < 200) {
        covered = true;
        break;
      }
    }
    if (!covered) return { events, complete: false };
  }
  return { events, complete: true };
}

// Tronscan first, same batch call as the instant scanner, filtered to this UTC day.
// TronGrid (including the keyless retry) is only the fallback. A missing list or a
// non-success payload throws, so the day stays pending. A valid empty list is zero.
async function scanTronDay(startMs, endMs, key, tronscanKey = "") {
  const scanKey = String(tronscanKey || "").trim();
  if (scanKey) {
    try {
      const events = await readTronscanDay(startMs, endMs, scanKey);
      console.log("Tron daily scan used Tronscan.");
      return { events, complete: true };
    } catch (error) {
      const detail = error instanceof Error ? error.message : "request failed";
      console.warn(`Tronscan daily scan failed; using TronGrid. ${redactSnippet(detail, [scanKey, key])}`);
    }
  }
  const result = await readTrongridDay(startMs, endMs, key);
  console.log("Tron daily scan used TronGrid.");
  return result;
}

export async function scanDailyChain(chain, date, secrets) {
  const { startMs, endMs } = utcDayBounds(date);
  if (chain === "ethereum") {
    const usdt = await scanEvmDay("ethereum", "USDT", [TOPICS.issue, TOPICS.redeem], startMs, endMs, secrets.etherscan);
    const usdc = await scanEvmDay("ethereum", "USDC", [TOPICS.mint, TOPICS.burn], startMs, endMs, secrets.etherscan);
    return { events: [...usdt.events, ...usdc.events], complete: usdt.complete && usdc.complete };
  }
  if (chain === "solana") return scanSolanaDay(startMs, endMs, secrets.helius);
  if (chain === "tron") return scanTronDay(startMs, endMs, secrets.tron, secrets.tronscan);
  if (chain === "arbitrum") return scanArbitrumDay(startMs, endMs, secrets.etherscan);
  throw new Error(`No daily mint and burn scan for ${chain}.`);
}

const SCAN_JOBS = [
  ["ethereum-usdt", "ethereum"],
  ["ethereum-usdc", "ethereum"],
  ["polygon-usdc", "polygon"],
  ["arbitrum-usdc", "arbitrum"],
  ["arbitrum-usdt0", "arbitrum"],
  ["tron-usdt", "tron"],
  ["solana-usdc-mint", "solana"],
  ["solana-usdc-burn", "solana"],
  ["solana-usdt-mint", "solana"],
  ["solana-usdt-burn", "solana"],
];

export function scanJobNames(chains = INSTANT_CHAINS) {
  return SCAN_JOBS.filter(([, chain]) => chains.has(chain)).map(([name]) => name);
}

export async function scanAll(state, secrets, options = {}) {
  const cursors = { ...(state?.cursors || {}) };
  const found = [];
  const notes = [];
  const failures = [];
  const enabled = options.chains || INSTANT_CHAINS;
  const runners = {
    "ethereum-usdt": () => scanEthereumUsdt(cursors["ethereum-usdt"], secrets.etherscan),
    "ethereum-usdc": () => scanEthereumUsdc(cursors["ethereum-usdc"], secrets.etherscan),
    "polygon-usdc": () => scanPolygonUsdc(cursors["polygon-usdc"], secrets.etherscan),
    "arbitrum-usdc": () => scanArbitrumUsdc(cursors["arbitrum-usdc"], secrets.etherscan),
    "arbitrum-usdt0": () => scanArbitrumUsdt0(cursors["arbitrum-usdt0"], secrets.etherscan),
    "tron-usdt": () => scanTronUsdt(cursors["tron-usdt"], secrets.tron, secrets.tronscan),
    "solana-usdc-mint": () => scanSolana("mint", cursors["solana-usdc-mint"], secrets.helius, "USDC"),
    "solana-usdc-burn": () => scanSolana("burn", cursors["solana-usdc-burn"], secrets.helius, "USDC"),
    "solana-usdt-mint": () => scanSolana("mint", cursors["solana-usdt-mint"], secrets.helius, "USDT"),
    "solana-usdt-burn": () => scanSolana("burn", cursors["solana-usdt-burn"], secrets.helius, "USDT"),
  };
  const jobs = scanJobNames(enabled).map((name) => [name, runners[name]]);
  for (const [name, run] of jobs) {
    try {
      const result = await run();
      cursors[name] = result.cursor;
      found.push(...result.events);
      if (result.behind) notes.push(`${name} is still behind the chain head and will continue next run.`);
      if (result.gap) notes.push(`${name} moved faster than this page window. Older signatures in the gap were not read.`);
    } catch (error) {
      failures.push(name);
      const detail = error instanceof Error ? error.message : "request failed";
      const warning = `${name} failed and will be retried next run. ${detail}`;
      notes.push(warning);
      console.warn(warning);
    }
  }
  if (failures.length === jobs.length) {
    throw new Error(`Mint/burn scan failed for every source (${failures.join(", ")}).`);
  }
  return { cursors, events: found, notes, failures };
}
