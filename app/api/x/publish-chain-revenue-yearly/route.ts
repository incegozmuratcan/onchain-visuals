import { createShareCardPublisher } from "@/lib/x/publishShareCard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = createShareCardPublisher({
  slug: "chain-revenue-yearly",
  period: "yearly",
  layout: "chain-revenue-yearly",
  view: "yearly",
  badge: "1Y",
  fileName: "chain-revenue-yearly.png",
  caption: (snapshot) => String(snapshot.metadata?.caption || ""),
});
