import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { compressMintBurnPng, pngSize } from "../lib/mint-burn/capture.mjs";

const execFileAsync = promisify(execFile);

test("a missing oxipng keeps the original mint/burn PNG", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mint-burn-png-"));
  const pngPath = path.join(dir, "card.png");
  const original = Buffer.from("not-a-real-png-but-the-fallback-must-keep-it");
  await writeFile(pngPath, original);
  const saved = process.env.PATH;
  process.env.PATH = path.join(dir, "empty");
  try {
    const result = await compressMintBurnPng(pngPath, original);
    assert.deepEqual(result, original);
    assert.deepEqual(await readFile(pngPath), original);
  } finally {
    process.env.PATH = saved;
  }
});

test("oxipng -o 4 --strip safe keeps the PNG dimensions", async (t) => {
  try {
    await execFileAsync("oxipng", ["--version"]);
  } catch {
    t.skip("oxipng is not installed");
    return;
  }
  const dir = await mkdtemp(path.join(tmpdir(), "mint-burn-png-"));
  const pngPath = path.join(dir, "card.png");
  const original = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await writeFile(pngPath, original);
  const optimized = await compressMintBurnPng(pngPath, original);
  assert.deepEqual(pngSize(optimized), pngSize(original));
  assert.deepEqual(await readFile(pngPath), optimized);
  assert.ok(optimized.length <= original.length);
});
