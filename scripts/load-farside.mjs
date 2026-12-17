/**
 * Transpile the Farside parser and the TBIT snapshot helper for the X jobs.
 * The jobs run plain Node, so the TypeScript sources are copied into a temp
 * directory with .mjs extensions before import.
 */
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

function transpile(source) {
  return ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    })
    .outputText.replace(/from\s+['"]\.\/http['"]/g, "from './http.mjs'")
    .replace(/from\s+['"]\.\/tbit['"]/g, "from './tbit.mjs'")
    .replace(/from\s+['"]\.\.\/btcEthEtfWeek['"]/g, "from './btcEthEtfWeek.mjs'");
}

export async function loadFarsideModule(root, prefix) {
  const sourceDir = path.join(root, "lib", "onchain", "sources");
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  const copies = [
    [path.join(sourceDir, "http.ts"), "http.mjs"],
    [path.join(sourceDir, "tbit.ts"), "tbit.mjs"],
    [path.join(sourceDir, "farside.ts"), "farside.mjs"],
    [path.join(root, "lib", "onchain", "btcEthEtfWeek.ts"), "btcEthEtfWeek.mjs"],
  ];
  for (const [sourcePath, outName] of copies) {
    const source = await readFile(sourcePath, "utf8");
    await writeFile(path.join(dir, outName), transpile(source));
  }
  return import(pathToFileURL(path.join(dir, "farside.mjs")).href);
}
