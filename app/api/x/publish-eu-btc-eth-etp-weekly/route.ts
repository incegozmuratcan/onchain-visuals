import { NextRequest } from "next/server";
import { publishEtpWeeklyCard } from "@/lib/x/publishEtpWeekly";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export function POST(request: NextRequest) {
  return publishEtpWeeklyCard(request, "eu-btc-eth");
}
