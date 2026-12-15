"use client";

import { useRef } from "react";
import { toPng } from "html-to-image";
import { ExportButton, FreshnessBadge } from "../ChartShell";
import { EuBtcEthEtpCard, type EuEtpBoard } from "@/components/share/EuBtcEthEtpCard";

export function EuBtcEthEtpFlowboard({ data, capture = false }: { data: any; capture?: boolean }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const board = (data?.series?.cards?.[0] || null) as EuEtpBoard | null;
  if (!board?.panels?.length) return null;

  async function downloadCard() {
    const node = cardRef.current;
    if (!node) return;
    const dataUrl = await toPng(node, { pixelRatio: 2, cacheBust: true, backgroundColor: "#f3f4f7" });
    const link = document.createElement("a");
    link.download = `eu-btc-eth-etp-weekly-${data?.metadata?.weekStart || "latest"}.png`;
    link.href = dataUrl;
    link.click();
  }

  const card = (
    <EuBtcEthEtpCard board={board} updatedAt={data?.freshness?.lastUpdatedAt} cardRef={cardRef} />
  );

  if (capture) {
    return (
      <div data-capture="share-card" className="m-0 box-border overflow-hidden" style={{ width: 1536, height: 1134 }}>
        {card}
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FreshnessBadge status={data?.freshness?.status || data?.status || "missing"} />
        <ExportButton onClick={downloadCard} />
      </div>
      <div className="overflow-x-auto">{card}</div>
    </section>
  );
}
