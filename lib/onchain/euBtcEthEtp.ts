import path from "node:path";
import { buildEuBtcEthBoardFromDir } from "../../scripts/etp/btcEthWeekly.mjs";

export async function loadEuBtcEthEtpBoard(now: Date = new Date()) {
  return buildEuBtcEthBoardFromDir(path.join(process.cwd(), "data", "etp"), { now });
}
