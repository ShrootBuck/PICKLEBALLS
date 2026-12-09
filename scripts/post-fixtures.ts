import type { Prisma, PrismaClient } from "@/generated/prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

// Fixture shortcuts for detail rows that share their post's id.
export function createCheckInPost(
  db: Db,
  input: {
    id?: string;
    checkInId: string;
    userId: string;
    circleId: string;
    day: Date;
    signal: "YAY" | "NAY";
    valence?: number | null;
    feelings?: string[];
    impacts?: string[];
    prompt?: string | null;
    journal?: string | null;
    mediaIds?: string[];
    createdAt?: Date;
    requiredApprovals?: number;
  },
) {
  return db.post.create({
    data: {
      id: input.id,
      kind: "CHECK_IN",
      circleId: input.circleId,
      authorId: input.userId,
      body: input.journal ?? null,
      mediaIds: input.mediaIds ?? [],
      createdAt: input.createdAt,
      requiredApprovals: input.requiredApprovals ?? 0,
      reviewStatus: input.requiredApprovals ? "PENDING" : "APPROVED",
      checkIn: {
        create: {
          checkInId: input.checkInId,
          day: input.day,
          signal: input.signal,
          valence: input.valence ?? null,
          feelings: input.feelings ?? [],
          impacts: input.impacts ?? [],
          prompt: input.prompt ?? null,
        },
      },
    },
  });
}

export function createScreenTimePost(
  db: Db,
  input: {
    userId: string;
    circleId: string;
    weekStart: Date;
    readingId: string;
    mediaId: string;
    requiredApprovals?: number;
  },
) {
  return db.post.create({
    data: {
      kind: "SCREEN_TIME",
      circleId: input.circleId,
      authorId: input.userId,
      mediaIds: [input.mediaId],
      requiredApprovals: input.requiredApprovals ?? 0,
      reviewStatus: input.requiredApprovals ? "PENDING" : "APPROVED",
      screenTime: {
        create: {
          userId: input.userId,
          circleId: input.circleId,
          weekStart: input.weekStart,
          readingId: input.readingId,
        },
      },
    },
  });
}
