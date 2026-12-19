import { createShareCardPublisher } from "@/lib/x/publishShareCard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = createShareCardPublisher({
  slug: "chain-stablecoin-supply-yearly",
  period: "yearly",
  layout: "stablecoin-supply-yearly",
  view: "yearly",
  badge: "1Y",
  fileName: "stablecoin-supply-yearly.png",
  caption: (snapshot) => String(snapshot.metadata?.caption || ""),
});
