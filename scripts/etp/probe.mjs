#!/usr/bin/env node
/**
 * Access probe for the European ETP sources. Logs HTTP status, final URL,
 * content-type, and byte size. No secrets. Exits 0 even when a source is down.
 *
 * Usage: node scripts/etp/probe.mjs
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { BROWSER_UA } from "./sources.mjs";

const exec = promisify(execFile);
const MAX_REDIRECTS = 5;

const TARGETS = [
  { name: "21shares-product-list", url: "https://www.21shares.com/en-eu/product" },
  { name: "21shares-product-details", url: "https://api.primary.21shares.com/api/product_details/ABTC" },
  { name: "21shares-valuation-history", url: "https://api.primary.21shares.com/api/product_valuation_history/ABTC" },
  {
    name: "21shares-secondary-product-details",
    url: "https://api.secondary.21shares.com/api/product_details/ABTC",
  },
  {
    name: "vaneck-nav-bitcoin",
    url: "https://www.vaneck.com/de/en/etf/digital-assets/investments/bitcoin-etp/downloads/fundhistoprices/",
    cookies: true,
  },
  {
    name: "vaneck-units-bitcoin",
    url: "https://www.vaneck.com/de/en/etf/digital-assets/investments/bitcoin-etp/downloads/coin-entitlement-history/",
    cookies: true,
  },
  { name: "bitwise-products", url: "https://bitwiseinvestments.eu/products/" },
  {
    name: "bitwise-physical-bitcoin",
    url: "https://bitwiseinvestments.eu/products/bitwise-physical-bitcoin-etp/",
  },
];

function noteFor(body) {
  const text = body.toString("utf8");
  if (text.includes("DATA_UNAVAILABLE")) return " DATA_UNAVAILABLE";
  if (text.includes("cken=true") || text.includes("disabled-cookies")) return " cookie-redirect";
  return "";
}

function logLine(name, method, result) {
  console.log(
    [
      `source=${name}`,
      `method=${method}`,
      `status=${result.status}`,
      `final=${result.finalUrl}`,
      `content_type=${result.contentType || "-"}`,
      `bytes=${result.bytes}`,
    ].join(" ") + (result.note || ""),
  );
}

async function fetchProbe(url, { cookies = false } = {}) {
  const jar = new Map();
  let current = url;
  let status = 0;
  let contentType = "";
  let body = Buffer.alloc(0);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const headers = { accept: "*/*", "user-agent": BROWSER_UA };
    if (cookies && jar.size) headers.cookie = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
    const res = await fetch(current, { headers, redirect: "manual", signal: AbortSignal.timeout(30000) });
    status = res.status;
    contentType = res.headers.get("content-type") || "";
    body = Buffer.from(await res.arrayBuffer());
    if (cookies && typeof res.headers.getSetCookie === "function") {
      for (const line of res.headers.getSetCookie()) {
        const pair = line.split(";")[0];
        const eq = pair.indexOf("=");
        if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
    if (status < 300 || status >= 400) {
      return { status, finalUrl: current, contentType, bytes: body.length, note: noteFor(body) };
    }
    const location = res.headers.get("location");
    if (!location || hop === MAX_REDIRECTS) {
      return {
        status,
        finalUrl: current,
        contentType,
        bytes: body.length,
        note: `${noteFor(body)} redirect-limit`,
      };
    }
    current = new URL(location, current).href;
  }
  return { status, finalUrl: current, contentType, bytes: body.length, note: noteFor(body) };
}

async function curlProbe(url, { cookies = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "etp-probe-"));
  const out = path.join(dir, "body.bin");
  const jar = path.join(dir, "cookies.txt");
  await writeFile(jar, "");
  const args = [
    "-sS",
    "--compressed",
    "-L",
    "--max-redirs",
    String(MAX_REDIRECTS),
    "--max-time",
    "30",
    "-A",
    BROWSER_UA,
    "-D",
    "-",
    "-o",
    out,
    "-w",
    "\n__CURL__%{http_code}\t%{content_type}\t%{size_download}\t%{url_effective}",
  ];
  if (cookies) args.push("-c", jar, "-b", jar);
  args.push(url);
  try {
    const { stdout } = await exec("curl", args, { maxBuffer: 2 * 1024 * 1024 });
    const marker = stdout.lastIndexOf("__CURL__");
    const meta = stdout.slice(marker + "__CURL__".length).trim();
    const [status, contentType, size, finalUrl] = meta.split("\t");
    const body = await readFile(out);
    return {
      status: Number(status),
      finalUrl,
      contentType,
      bytes: body.length || Number(size),
      note: noteFor(body),
    };
  } catch (err) {
    const detail = `${err.stderr || ""} ${err.message || ""}`;
    if (detail.includes("redirect")) {
      return { status: 302, finalUrl: url, contentType: "-", bytes: 0, note: " redirect-limit" };
    }
    throw err;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function probeAll() {
  for (const target of TARGETS) {
    try {
      logLine(target.name, "curl", await curlProbe(target.url, target));
    } catch (err) {
      console.log(`source=${target.name} method=curl status=error final=${target.url} content_type=- bytes=0 ${err.message}`);
    }
    try {
      logLine(target.name, "fetch", await fetchProbe(target.url, target));
    } catch (err) {
      console.log(`source=${target.name} method=fetch status=error final=${target.url} content_type=- bytes=0 ${err.message}`);
    }
    if (target.cookies) {
      try {
        logLine(`${target.name}-no-cookie`, "curl", await curlProbe(target.url, { cookies: false }));
      } catch (err) {
        console.log(`source=${target.name}-no-cookie method=curl status=error final=${target.url} content_type=- bytes=0 ${err.message}`);
      }
      try {
        logLine(`${target.name}-no-cookie`, "fetch", await fetchProbe(target.url, { cookies: false }));
      } catch (err) {
        console.log(`source=${target.name}-no-cookie method=fetch status=error final=${target.url} content_type=- bytes=0 ${err.message}`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  probeAll().catch((err) => {
    console.error(`ETP probe failed: ${err.message}`);
    process.exit(1);
  });
}
