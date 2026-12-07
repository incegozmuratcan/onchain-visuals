/**
 * Minimal xlsx reader for the VanEck NAV and units workbooks.
 * Those files are one sheet of shared strings. No spreadsheet dependency.
 */
import { inflateRawSync } from "node:zlib";

function decodeXml(value) {
  return String(value)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

export function unzip(buffer) {
  const files = new Map();
  let offset = 0;
  const view = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  while (offset + 30 <= view.length) {
    const sig = view.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = view.readUInt16LE(offset + 8);
    const flags = view.readUInt16LE(offset + 6);
    let compSize = view.readUInt32LE(offset + 18);
    const nameLen = view.readUInt16LE(offset + 26);
    const extraLen = view.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = view.toString("utf8", nameStart, nameStart + nameLen);
    let dataStart = nameStart + nameLen + extraLen;
    if ((flags & 0x8) !== 0 && compSize === 0) {
      const marker = view.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]), dataStart);
      if (marker < 0) throw new Error(`Zip entry ${name} has no data descriptor.`);
      compSize = marker - dataStart;
    }
    const compressed = view.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error(`Zip method ${method} is not supported.`);
    files.set(name, data);
    offset = dataStart + compSize;
    if ((flags & 0x8) !== 0) offset += 16;
  }
  return files;
}

function sharedStrings(xml) {
  const strings = [];
  for (const item of xml.matchAll(/<[^:>]*:?si\b[^>]*>([\s\S]*?)<\/[^:>]*:?si>/g)) {
    const parts = [...item[1].matchAll(/<[^:>]*:?t\b[^>]*>([\s\S]*?)<\/[^:>]*:?t>/g)].map((part) =>
      decodeXml(part[1]),
    );
    strings.push(parts.join(""));
  }
  return strings;
}

function sheetRows(xml, strings) {
  const rows = [];
  for (const row of xml.matchAll(/<[^:>]*:?row\b[^>]*>([\s\S]*?)<\/[^:>]*:?row>/g)) {
    const cells = {};
    for (const cell of row[1].matchAll(/<[^:>]*:?c\b([^>]*)(?:\/>|>([\s\S]*?)<\/[^:>]*:?c>)/g)) {
      const attrs = cell[1] || "";
      const inner = cell[2] || "";
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs);
      if (!ref) continue;
      const type = /\bt="([^"]+)"/.exec(attrs);
      const value = /<[^:>]*:?v\b[^>]*>([\s\S]*?)<\/[^:>]*:?v>/.exec(inner);
      const inline = [...inner.matchAll(/<[^:>]*:?t\b[^>]*>([\s\S]*?)<\/[^:>]*:?t>/g)].map((part) =>
        decodeXml(part[1]),
      );
      let text = null;
      if (type?.[1] === "s" && value) text = strings[Number(value[1])] ?? null;
      else if (type?.[1] === "inlineStr") text = inline.join("");
      else if (value) text = decodeXml(value[1]);
      cells[ref[1]] = text;
    }
    rows.push(cells);
  }
  return rows;
}

export function readXlsx(buffer) {
  const files = unzip(buffer);
  const workbook = files.get("xl/workbook.xml");
  if (!workbook) throw new Error("Workbook has no xl/workbook.xml.");
  const workbookXml = workbook.toString("utf8");
  const sheetName = /<[^>]*sheet\b[^>]*name="([^"]+)"/.exec(workbookXml)?.[1] || null;
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") || "";
  const sheetTarget = /Id="[^"]+"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="[^"]+"/.exec(rels);
  let sheetPath = "xl/worksheets/sheet1.xml";
  const target = sheetTarget?.[1] || sheetTarget?.[2];
  if (target && target.includes("worksheets/")) {
    sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\.\//, "")}`;
    if (!sheetPath.startsWith("xl/")) sheetPath = `xl/${sheetPath}`;
  }
  const sheet = files.get(sheetPath) || files.get("xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("Workbook has no worksheet.");
  const shared = files.get("xl/sharedStrings.xml");
  const strings = shared ? sharedStrings(shared.toString("utf8")) : [];
  return { sheetName, rows: sheetRows(sheet.toString("utf8"), strings) };
}
