import { createShareCardPublisher } from "@/lib/x/publishShareCard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const POST = createShareCardPublisher({
  slug: "protocol-revenue-monthly",
  period: "monthly",
  layout: "protocol-revenue-monthly",
  view: "monthly",
  badge: "1M",
  fileName: "protocol-revenue-monthly.png",
  caption: (snapshot) => String(snapshot.metadata?.caption || ""),
});
