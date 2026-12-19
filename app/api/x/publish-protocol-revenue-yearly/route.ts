import { createShareCardPublisher } from "@/lib/x/publishShareCard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = createShareCardPublisher({
  slug: "protocol-revenue-yearly",
  period: "yearly",
  layout: "protocol-revenue-yearly",
  view: "yearly",
  badge: "1Y",
  fileName: "protocol-revenue-yearly.png",
  caption: (snapshot) => String(snapshot.metadata?.caption || ""),
});
