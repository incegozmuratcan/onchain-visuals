"use client";

import { useRef, type CSSProperties } from "react";
import { toPng } from "html-to-image";
import { ExportButton, FreshnessBadge } from "../ChartShell";
import { AltcoinFlowboardCard, type AltcoinBoard } from "@/components/share/AltcoinFlowboardCard";

const SCALE = 1.28;

export function AltcoinFlowboard({ data, capture = false }: { data: any; capture?: boolean }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const card = (data?.series?.cards?.[0] || null) as AltcoinBoard | null;
  if (!card) return null;
  const board: AltcoinBoard = card;
  const height = (board.coinSharesNote ? 1198 : 1182) * SCALE;

  async function downloadCard() {
    const node = cardRef.current;
    if (!node) return;
    const dataUrl = await toPng(node, { pixelRatio: 2, cacheBust: true, backgroundColor: "#f3f4f7" });
    const link = document.createElement("a");
    link.download = `altcoin-etp-flowboard-${board.periodLabel}.png`;
    link.href = dataUrl;
    link.click();
  }

  const frame = (
    <div style={{ width: 1536, height, background: "#f3f4f7" }}>
      <div style={{ width: 1200, zoom: SCALE } as CSSProperties}>
        <AltcoinFlowboardCard board={board} updatedAt={data?.freshness?.lastUpdatedAt} cardRef={cardRef} />
      </div>
    </div>
  );

  if (capture) {
    return (
      <div data-capture="share-card" className="m-0 box-border overflow-hidden" style={{ width: 1536, height, background: "#f3f4f7" }}>
        <div style={{ width: 1200, zoom: SCALE } as CSSProperties}>
          <AltcoinFlowboardCard board={board} updatedAt={data?.freshness?.lastUpdatedAt} cardRef={cardRef} />
        </div>
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FreshnessBadge status={data?.freshness?.status || data?.status || "missing"} />
        <ExportButton onClick={downloadCard} />
      </div>
      <div className="overflow-x-auto">{frame}</div>
    </section>
  );
}
