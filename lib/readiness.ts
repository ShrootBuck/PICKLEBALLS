import { existsSync } from "node:fs";
import { getPrisma } from "@/lib/prisma";

export function isDraining() {
  return !!process.env.PB_DRAIN_FILE && existsSync(process.env.PB_DRAIN_FILE);
}

// Exercise the application's generated column selections, even on an empty
// database. SELECT 1 can succeed while every real page fails on a removed field.
export async function checkReadiness() {
  const db = getPrisma();
  const missing = { id: "__pickleballs_readiness_no_record__" };
  await db.$transaction([
    db.user.findFirst({ where: missing }),
    db.commitment.findFirst({ where: missing }),
    db.workSession.findFirst({ where: missing }),
    db.directMessage.findFirst({ where: missing }),
    db.mediaUpload.findFirst({ where: missing }),
    db.notification.findFirst({ where: missing }),
    db.timeblockChat.findFirst({ where: missing }),
  ]);
}
