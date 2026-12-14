import { readFile } from "node:fs/promises";
import path from "node:path";
import { approvedLogoCandidateOverlay, logoSlug } from "@/lib/admin/logoDb";
import { buildAltcoinBoardFromDir } from "../../scripts/etp/altcoin.mjs";

type LogoRow = {
  id: string;
  name: string;
  logo: string;
  logoPlain: boolean;
  logoSource: string;
};

async function cachedLogo(id: string) {
  try {
    const raw = await readFile(path.join(process.cwd(), "artifacts/x-altcoin-etp/posted-state.json"), "utf8");
    const logos = JSON.parse(raw)?.logos;
    const entry = logos?.[id];
    return typeof entry?.renderUrl === "string" ? entry.renderUrl : null;
  } catch {
    return null;
  }
}

/**
 * Logo order from PR #193: Logo Manager approved, saved copy, static file, DefiLlama.
 * The static file and DefiLlama URL are chosen in scripts/etp/altcoin.mjs.
 * A missing logo never drops the row.
 */
export async function loadAltcoinEtpBoard(now: Date = new Date()) {
  const dir = path.join(process.cwd(), "data", "etp");
  const board = await buildAltcoinBoardFromDir(dir, { now });
  let overlay = new Map<string, string[]>();
  try {
    const names = board.rows.flatMap((row: LogoRow) => [row.name, row.id]);
    overlay = await approvedLogoCandidateOverlay(names, { throwOnError: true });
  } catch (error) {
    console.warn("Altcoin ETP approved logos are unavailable; using the saved copy, then the fixed list.", error);
  }
  const rows = [];
  for (const row of board.rows as LogoRow[]) {
    const approved =
      overlay.get(row.id)?.find(Boolean) ||
      overlay.get(logoSlug(row.name))?.find(Boolean) ||
      overlay.get(logoSlug(row.id))?.find(Boolean) ||
      null;
    if (approved) {
      rows.push({ ...row, logo: approved, logoPlain: false, logoSource: "approved" });
      continue;
    }
    const cached = await cachedLogo(row.id);
    if (cached) {
      rows.push({ ...row, logo: cached, logoPlain: false, logoSource: "cache" });
      continue;
    }
    rows.push(row);
  }
  return { ...board, rows };
}
