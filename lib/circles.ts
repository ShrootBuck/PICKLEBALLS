import "server-only";

import { randomBytes } from "node:crypto";
import {
  circleNameError,
  circleNameSchema,
  MAX_CIRCLE_NAME_LENGTH,
} from "@/lib/circle-name";
import { requireTimeZoneRuntime } from "@/lib/circle-time";
import { DomainError } from "@/lib/errors";
import { settlePostApprovalsInTransaction } from "@/lib/post-approvals";
import { getPrisma } from "@/lib/prisma";
import { requirePersonalAccount } from "@/lib/review-peer";
import { legacyTimeZone, timeZoneSchema } from "@/lib/time-zone-schema";
import { serializable } from "@/lib/transaction";

export { ACTIVE_CIRCLE_COOKIE, parseActiveCircleId } from "@/lib/circle-cookie";
export { MAX_CIRCLE_NAME_LENGTH } from "@/lib/circle-name";

export function slugifyCircleName(name: string) {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "circle";
}

async function uniqueSlug(base: string) {
  const prisma = getPrisma();
  let slug = base;
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await prisma.circle.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!existing) return slug;
    const suffix = randomBytes(3).toString("hex");
    slug = `${base.slice(0, 33)}-${suffix}`;
  }
  return `${base.slice(0, 24)}-${randomBytes(6).toString("hex")}`;
}

export async function createCircle(
  userId: string,
  rawName: string,
  rawTimeZone = legacyTimeZone,
) {
  requirePersonalAccount(userId);
  const parsedZone = timeZoneSchema.safeParse(rawTimeZone);
  if (!parsedZone.success) throw new DomainError("Choose a valid time zone.");
  const timeZone = parsedZone.data;
  const name = rawName.trim().slice(0, MAX_CIRCLE_NAME_LENGTH);
  if (!name) throw new Error("Give your circle a name.");
  const slug = await uniqueSlug(slugifyCircleName(name));
  return serializable(async (transaction) => {
    if (timeZone !== legacyTimeZone) await requireTimeZoneRuntime(transaction);
    const circle = await transaction.circle.create({
      data: { slug, name, timeZone },
    });
    const membership = await transaction.membership.create({
      data: { userId, circleId: circle.id, role: "OWNER" },
      include: { circle: true, user: true },
    });
    return { circle, membership };
  });
}

export async function listMyCircles(userId: string) {
  return getPrisma().membership.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: { circle: true },
  });
}

export async function renameCircle(
  userId: string,
  circleId: string,
  rawName: string,
) {
  const parsed = circleNameSchema.safeParse(rawName);
  if (!parsed.success) throw new DomainError(circleNameError);
  return serializable(async (tx) => {
    const member = await tx.membership.findUnique({
      where: { userId_circleId: { userId, circleId } },
    });
    if (!member) throw new DomainError("Circle not found.", 404);
    if (member.role !== "OWNER")
      throw new DomainError("Only the circle owner can change its name.", 403);
    return tx.circle.update({
      where: { id: circleId },
      data: { name: parsed.data },
      select: { id: true, name: true, slug: true, timeZone: true },
    });
  });
}

// Shrinking the circle can settle pending posts, but never reverses a verdict.
export async function removeCircleMember(
  userId: string,
  circleId: string,
  actorId: string,
) {
  return serializable(async (tx) => {
    const actor = await tx.membership.findUnique({
      where: { userId_circleId: { userId: actorId, circleId } },
    });
    if (actor?.role !== "OWNER")
      throw new DomainError("Only the circle owner can remove members.", 403);
    const result = await tx.membership.deleteMany({
      where: { userId, circleId, role: "MEMBER" },
    });
    if (result.count) {
      await tx.recurringTask.deleteMany({ where: { userId, circleId } });
      await tx.notification.deleteMany({
        where: { circleId, recipientId: userId },
      });
      await settlePostApprovalsInTransaction(tx, circleId);
    }
    return result;
  });
}

export async function updateCircleSettings(
  userId: string,
  circleId: string,
  rawName: string,
  rawTimeZone: string,
) {
  const name = circleNameSchema.safeParse(rawName);
  const timeZone = timeZoneSchema.safeParse(rawTimeZone);
  if (!name.success) throw new DomainError(circleNameError);
  if (!timeZone.success) throw new DomainError("Choose a valid time zone.");
  return serializable(async (tx) => {
    const member = await tx.membership.findUnique({
      where: { userId_circleId: { userId, circleId } },
      include: { circle: true },
    });
    if (!member) throw new DomainError("Circle not found.", 404);
    if (member.role !== "OWNER")
      throw new DomainError(
        "Only the circle owner can change its settings.",
        403,
      );
    if (timeZone.data !== member.circle.timeZone) {
      await requireTimeZoneRuntime(tx);
      // Cover streaks written by the previous release during the rolling overlap.
      await tx.$executeRaw`UPDATE "Streak" SET "startedDay" = ("startedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${member.circle.timeZone})::date WHERE "circleId" = ${circleId} AND "startedDay" IS NULL`;
      await tx.$executeRaw`UPDATE "Streak" SET "retiredTimeZone" = ${member.circle.timeZone} WHERE "circleId" = ${circleId} AND "retiredAt" IS NOT NULL AND "retiredTimeZone" IS NULL`;
    }
    return tx.circle.update({
      where: { id: circleId },
      data: { name: name.data, timeZone: timeZone.data },
      select: { id: true, name: true, slug: true, timeZone: true },
    });
  });
}
