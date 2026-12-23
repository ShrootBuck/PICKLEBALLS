import { afterAll, expect, mock, test } from "bun:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration runner.");
mock.module("server-only", () => ({}));
const { provisionReviewCircle, revokeReviewAccess } = await import(
  "@/lib/app-review-circle"
);
const { getPrisma } = await import("@/lib/prisma");
const { reserveInvite, redeemReservedInvite } = await import("@/lib/invites");
const { reviewPost } = await import("@/lib/post-approvals");
const { joinGroupInvite } = await import("@/lib/group-invites");
const db = getPrisma();
afterAll(async () => {
  await db.$disconnect();
});

test("standing App Review access reuses one private link and can be revoked independently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pb-review-"));
  const run = async (action: string, argument: string) => {
    const child = Bun.spawn(
      [
        process.execPath,
        "--conditions=react-server",
        "scripts/app-review-circle.ts",
        action,
        argument,
      ],
      { stdout: "pipe", stderr: "inherit" },
    );
    const log = await new Response(child.stdout).text();
    expect(await child.exited).toBe(0);
    expect(log).not.toContain("/join/");
  };
  const users = [randomUUID(), randomUUID(), randomUUID()];
  let id: string | undefined;
  try {
    const notes = join(dir, "notes.txt");
    await run("shared", notes);
    expect((await stat(notes)).mode & 0o777).toBe(0o600);
    const first = await readFile(notes, "utf8");
    id = first.match(/Review ID: ([a-f0-9-]+)/)?.[1];
    const token = first.match(/\/join\/(group_[\w-]+)/)?.[1];
    assert.ok(id && token);
    const other = join(dir, "other.txt");
    await run("shared", other);
    expect((await readFile(other, "utf8")) === first).toBe(true);
    const circleId = `app-review-circle-${id}`;
    const later = new Date("2100-01-01T00:00:00Z");
    expect(
      await db.invite.count({ where: { circleId, revokedAt: null } }),
    ).toBe(0);
    await db.user.createMany({
      data: users.map((userId) => ({
        id: userId,
        name: "Reviewer",
        email: `${userId}@example.invalid`,
      })),
    });
    for (const user of users.slice(0, 2)) {
      expect((await joinGroupInvite(token, user, later)).circleId).toBe(
        circleId,
      );
    }
    expect((await joinGroupInvite(token, users[0], later)).alreadyMember).toBe(
      true,
    );
    await run("revoke-link", id);
    await expect(joinGroupInvite(token, users[2], later)).rejects.toThrow(
      "revoked",
    );
    expect(
      await db.membership.count({ where: { circleId, role: "MEMBER" } }),
    ).toBe(2);
    expect(
      await db.circleInviteLink.count({ where: { circleId, joinCount: 2 } }),
    ).toBe(1);
  } finally {
    if (id)
      await db.circle.deleteMany({ where: { id: `app-review-circle-${id}` } });
    await db.user.deleteMany({
      where: { id: { in: id ? [...users, `app-review-peer-${id}`] : users } },
    });
    await rm(dir, { recursive: true, force: true });
  }
});

test("one reviewer can join and review the sample; revocation only removes this circle's access", async () => {
  const demo = await provisionReviewCircle();
  const other = await provisionReviewCircle();
  const reviewerId = `reviewer-${randomUUID()}`;
  try {
    await db.user.create({
      data: {
        id: reviewerId,
        name: "Reviewer",
        email: `${reviewerId}@example.invalid`,
      },
    });
    expect(await db.account.count({ where: { userId: demo.peerId } })).toBe(0);
    expect(await db.session.count({ where: { userId: demo.peerId } })).toBe(0);
    const claim = await reserveInvite(demo.token);
    assert.ok(claim);
    await redeemReservedInvite(claim.inviteId, claim.claimNonce, reviewerId);
    expect(await reserveInvite(demo.token)).toBeNull();
    expect(
      await db.membership.count({
        where: { userId: reviewerId, circleId: other.circleId },
      }),
    ).toBe(0);
    const proof = await db.taskProof.findFirstOrThrow({
      where: { post: { circleId: demo.circleId } },
      include: { image: true },
    });
    expect(proof.image?.sizeBytes).toBeGreaterThan(1024);
    await reviewPost(reviewerId, demo.circleId, {
      id: proof.id,
      revision: 0,
      decision: "APPROVED",
      note: "I can see the lighting study.",
      mediaIds: [],
    });
    expect(
      (
        await db.commitment.findUniqueOrThrow({
          where: { id: proof.commitmentId },
        })
      ).status,
    ).toBe("VERIFIED");
    await revokeReviewAccess(demo.id);
    expect(
      await db.membership.count({
        where: { circleId: demo.circleId, userId: reviewerId },
      }),
    ).toBe(0);
    expect(await db.user.count({ where: { id: reviewerId } })).toBe(1);
    await revokeReviewAccess(other.id);
    expect(await reserveInvite(other.token)).toBeNull();
  } finally {
    await db.circle.deleteMany({
      where: { id: { in: [demo.circleId, other.circleId] } },
    });
    await db.user.deleteMany({
      where: { id: { in: [demo.peerId, other.peerId, reviewerId] } },
    });
  }
});
