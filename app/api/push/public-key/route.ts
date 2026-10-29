import { NextResponse } from "next/server";
import { instrumentRoute } from "@/lib/analytics/route";
import { getVapidPublicKey } from "@/lib/push";

export const runtime = "nodejs";

async function handleGET() {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return NextResponse.json(
      { error: "Push not configured." },
      { status: 503 },
    );
  }
  return NextResponse.json({ publicKey });
}

export const GET = instrumentRoute("/api/push/public-key", handleGET);
