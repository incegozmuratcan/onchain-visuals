import { createShareCardPublisher } from "@/lib/x/publishShareCard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = createShareCardPublisher({
  slug: "btc-eth-etf-yearly-flowboard",
  period: "yearly",
  layout: "btc-eth-yearly-split",
  view: "yearly",
  fileName: "btc-eth-etf-yearly-flowboard.png",
  caption: (snapshot) => String(snapshot.metadata?.caption || ""),
});
