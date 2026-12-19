import { createShareCardPublisher } from "@/lib/x/publishShareCard";
import { buildProtocolRevenueCaption } from "@/lib/onchain/protocolRevenueCaption";
import { createChainMention } from "@/lib/share/chain-x-handles";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = createShareCardPublisher({
  slug: "protocol-revenue-weekly",
  period: "weekly",
  layout: "protocol-revenue-weekly",
  view: "weekly",
  badge: "7D",
  fileName: "protocol-revenue-weekly.png",
  caption: (snapshot) =>
    snapshot.metadata?.caption ||
    buildProtocolRevenueCaption(
      {
        kind: "weekly",
        start: snapshot.metadata.periodStart,
        end: snapshot.metadata.periodEnd,
        total: snapshot.metadata.totalRevenue,
        previousTotal: snapshot.metadata.previousTotal,
        protocolCount: snapshot.metadata.protocolCount,
        rows: snapshot.series?.bars || [],
        priorLeader: null,
        tether: snapshot.metadata?.issuers?.tether?.value || 0,
        circle: snapshot.metadata?.issuers?.circle?.value || 0,
      },
      createChainMention(),
    ),
});
