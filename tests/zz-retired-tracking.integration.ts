import { afterAll, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { getPrisma } from "@/lib/prisma";
import { checkReadiness } from "@/lib/readiness";

mock.module("server-only", () => ({}));
const { socialTaskInclude, toSocialTask } = await import("@/lib/social-data");

const url = process.env.DIRECT_DATABASE_URL;
if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  !url ||
  new URL(url).hostname !== "127.0.0.1"
)
  throw new Error("Cleanup tests require disposable loopback Postgres.");
const db = getPrisma();
afterAll(() => db.$disconnect());

// This suite runs last: it advances the disposable database to the staged
// contract shape and intentionally leaves it there until the runner removes it.
test("generation 2 Prisma reads and proof writes work after the staged contract", async () => {
  const suffix = crypto.randomUUID();
  const user = await db.user.create({
    data: { name: "Cleanup check", email: `${suffix}@example.invalid` },
  });
  const circle = await db.circle.create({
    data: { slug: suffix, name: "Cleanup check" },
  });
  await db.membership.create({
    data: { userId: user.id, circleId: circle.id },
  });
  const task = await db.commitment.create({
    data: {
      userId: user.id,
      circleId: circle.id,
      title: "Preserve proof",
      day: new Date(),
      dueAt: new Date(Date.now() + 86400000),
    },
  });
  const proof = await db.taskProof.create({
    data: {
      post: {
        create: {
          kind: "PROOF",
          requiredApprovals: 0,
          circle: { connect: { id: circle.id } },
          author: { connect: { id: user.id } },
          body: "Keep this evidence",
        },
      },
      commitment: { connect: { id: task.id } },
      isLate: false,
    },
  });
  const pending = await db.pendingProof.create({
    data: {
      commitmentId: task.id,
      ownerId: user.id,
      circleId: circle.id,
      mediaIds: ["retained-upload"],
    },
  });
  const pg = new Client({ connectionString: url });
  await pg.connect();
  try {
    await pg.query(
      readFileSync(
        new URL(
          "../deploy/pending/retire-time-tracking/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await checkReadiness();
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: user.id } })).name,
    ).toBe("Cleanup check");
    expect(
      await db.taskProof.findUniqueOrThrow({ where: { id: proof.id } }),
    ).toEqual(proof);
    expect(
      await db.pendingProof.findUniqueOrThrow({ where: { id: pending.id } }),
    ).toEqual(pending);
    const serialized = toSocialTask(
      await db.commitment.findUniqueOrThrow({
        where: { id: task.id },
        include: socialTaskInclude,
      }),
    );
    expect(serialized.proof?.id).toBe(proof.id);
    expect(serialized).not.toHaveProperty("workSessions");
    const next = await db.taskProof.create({
      data: {
        post: {
          create: {
            kind: "PROOF",
            requiredApprovals: 0,
            circle: { connect: { id: circle.id } },
            author: { connect: { id: user.id } },
          },
        },
        commitment: { connect: { id: task.id } },
        isLate: false,
      },
    });
    expect(next).not.toHaveProperty("startedAt");
    expect(next).not.toHaveProperty("completedAt");
    expect(
      await db.pendingProof.create({
        data: {
          commitmentId: task.id,
          ownerId: user.id,
          circleId: circle.id,
          mediaIds: ["new-upload"],
        },
      }),
    ).toHaveProperty("id");
  } finally {
    await pg.end();
  }
});
