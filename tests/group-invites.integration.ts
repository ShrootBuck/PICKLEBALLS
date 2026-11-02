import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use bun run test:integration with disposable Postgres.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { createGroupInvite, groupInviteView, joinGroupInvite } = await import(
  "@/lib/group-invites"
);
const {
  reserveInvite,
  findReservedInvite,
  redeemReservedInvite,
  createInviteToken,
  hashInviteToken,
} = await import("@/lib/invites");
const db = getPrisma();
const prefix = `invites-${randomUUID()}`;
const circleId = `${prefix}-circle`;
const oauthUsers: string[] = [];
const users = Array.from({ length: 12 }, (_, index) => `${prefix}-${index}`);
beforeAll(async () => {
  await db.circle.create({
    data: { id: circleId, name: "Invite test", slug: prefix },
  });
  await db.user.createMany({
    data: users.map((id) => ({ id, name: id, email: `${id}@example.invalid` })),
  });
  await db.membership.create({
    data: { circleId, userId: users[0], role: "OWNER" },
  });
});
afterAll(async () => {
  await db.circle.delete({ where: { id: circleId } });
  await db.user.deleteMany({
    where: { id: { in: [...users, ...oauthUsers] } },
  });
  await db.$disconnect();
});
async function link() {
  const row = await createGroupInvite(circleId, 7);
  const view = await groupInviteView(
    row,
    "http://localhost",
    "America/Phoenix",
  );
  assert.ok(view.url);
  const token = new URL(view.url).pathname.split("/").at(-1);
  assert.ok(token);
  expect(row.encryptedToken).not.toContain(token);
  expect(row.tokenHash).toBe(hashInviteToken(token));
  expect(
    (await groupInviteView(row, "http://localhost", "America/Phoenix")).url,
  ).toBe(view.url);
  return { row, token };
}
test("one link supports concurrent OAuth reservations and joins without renaming members", async () => {
  const { row, token } = await link();
  const claims = await Promise.all(
    users.slice(1, 7).map(() => reserveInvite(token)),
  );
  expect(claims.every(Boolean)).toBe(true);
  await Promise.all(
    claims.map(async (claim, index) => {
      assert.ok(claim);
      expect(
        await findReservedInvite(claim.inviteId, claim.claimNonce),
      ).not.toBeNull();
      await redeemReservedInvite(
        claim.inviteId,
        claim.claimNonce,
        users[index + 1],
      );
    }),
  );
  expect(await db.membership.count({ where: { circleId } })).toBe(7);
  expect(
    (await db.circleInviteLink.findUniqueOrThrow({ where: { id: row.id } }))
      .joinCount,
  ).toBe(6);
  expect(
    (await db.user.findUniqueOrThrow({ where: { id: users[1] } })).name,
  ).toBe(users[1]);
  expect(
    (
      await db.membership.findUniqueOrThrow({
        where: { userId_circleId: { userId: users[1], circleId } },
      })
    ).role,
  ).toBe("MEMBER");
});
test("retries, concurrent double submits and owner visits never duplicate membership or downgrade roles", async () => {
  const { row, token } = await link();
  await Promise.all(
    Array.from({ length: 8 }, () => joinGroupInvite(token, users[7])),
  );
  expect(
    (await db.circleInviteLink.findUniqueOrThrow({ where: { id: row.id } }))
      .joinCount,
  ).toBe(1);
  expect((await joinGroupInvite(token, users[7])).alreadyMember).toBe(true);
  expect((await joinGroupInvite(token, users[0])).alreadyMember).toBe(true);
  expect(
    (
      await db.membership.findUniqueOrThrow({
        where: { userId_circleId: { userId: users[0], circleId } },
      })
    ).role,
  ).toBe("OWNER");
});
test("revocation blocks an OAuth claim already in flight and direct joins; existing members still open the circle", async () => {
  const { row, token } = await link();
  const claim = await reserveInvite(token);
  assert.ok(claim);
  expect(claim).not.toBeNull();
  await db.circleInviteLink.update({
    where: { id: row.id },
    data: { revokedAt: new Date() },
  });
  expect(await reserveInvite(token)).toBeNull();
  expect(await findReservedInvite(claim.inviteId, claim.claimNonce)).toBeNull();
  await expect(
    redeemReservedInvite(claim.inviteId, claim.claimNonce, users[8]),
  ).rejects.toThrow();
  await expect(joinGroupInvite(token, users[8])).rejects.toThrow("revoked");
  expect(
    await db.membership.findUnique({
      where: { userId_circleId: { userId: users[8], circleId } },
    }),
  ).toBeNull();
  expect((await joinGroupInvite(token, users[0])).alreadyMember).toBe(true);
});
test("expiration, tampered tokens and mismatched OAuth claims fail closed", async () => {
  const { row, token } = await link();
  const claim = await reserveInvite(token);
  assert.ok(claim);
  expect(await reserveInvite(`${token}bad`)).toBeNull();
  expect(await findReservedInvite("group:wrong", token)).toBeNull();
  expect(await findReservedInvite(claim.inviteId, `${token}bad`)).toBeNull();
  const expired = new Date(row.expiresAt.getTime() + 1);
  expect(await reserveInvite(token, expired)).toBeNull();
  await expect(joinGroupInvite(token, users[9], expired)).rejects.toThrow(
    "expired",
  );
});
test("personal invites retain exclusive claims, single use and the original display-name behavior", async () => {
  const token = createInviteToken();
  await db.invite.create({
    data: {
      circleId,
      tokenHash: hashInviteToken(token),
      label: "Personal Friend",
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  const claims = await Promise.all([
    reserveInvite(token),
    reserveInvite(token),
  ]);
  expect(claims.filter(Boolean)).toHaveLength(1);
  const claim = claims.find(Boolean);
  assert.ok(claim);
  await redeemReservedInvite(claim.inviteId, claim.claimNonce, users[10]);
  expect(await reserveInvite(token)).toBeNull();
  expect(
    (await db.user.findUniqueOrThrow({ where: { id: users[10] } })).name,
  ).toBe("Personal Friend");
});

for (const providerId of ["discord", "google"] as const) {
  test(`real ${providerId} callback hooks register and join two users from one reusable link`, async () => {
    const { auth } = await import("@/lib/auth");
    const context = await auth.$context;
    const provider = (await context.socialProviders).find(
      (candidate) => candidate.id === providerId,
    );
    assert.ok(provider);
    const oldValidate = provider.validateAuthorizationCode;
    const oldInfo = provider.getUserInfo;
    provider.validateAuthorizationCode = async () => ({
      accessToken: "test-token",
    });
    const { token } = await link();
    const origin = process.env.BETTER_AUTH_URL || "http://localhost:3317";
    try {
      // Start both sign-ins before either callback returns.
      const starts = await Promise.all(
        [0, 1].map(async () => {
          const response = await auth.handler(
            new Request(`${origin}/api/auth/sign-in/social`, {
              method: "POST",
              headers: { "content-type": "application/json", origin },
              body: JSON.stringify({
                provider: providerId,
                callbackURL: "/?joined=1",
                requestSignUp: true,
                additionalData: { inviteToken: token },
              }),
            }),
          );
          expect(response.status).toBe(200);
          return {
            state: new URL((await response.json()).url).searchParams.get(
              "state",
            ),
            cookies: response.headers
              .getSetCookie()
              .map((cookie) => cookie.split(";")[0])
              .join("; "),
          };
        }),
      );
      for (const [index, start] of starts.entries()) {
        const email = `${prefix}-${providerId}-oauth-${index}@example.invalid`;
        provider.getUserInfo = async () => ({
          user: {
            name: `OAuth Friend ${index}`,
            email,
            emailVerified: true,
          },
          data: {
            id: `${prefix}-${providerId}-${index}`,
            sub: `${prefix}-${providerId}-${index}`,
          },
        });
        const callback = await auth.handler(
          new Request(
            `${origin}/api/auth/callback/${providerId}?code=test-code&state=${encodeURIComponent(start.state || "")}`,
            { headers: { cookie: start.cookies } },
          ),
        );
        expect(callback.status).toBe(302);
        expect(callback.headers.get("location")).toContain("joined=1");
        expect(
          callback.headers
            .getSetCookie()
            .some((cookie) => cookie.includes(`pb_active_circle=${circleId}`)),
        ).toBe(true);
        const user = await db.user.findUniqueOrThrow({ where: { email } });
        oauthUsers.push(user.id);
        const account = await db.account.findFirstOrThrow({
          where: { userId: user.id, providerId },
        });
        expect(account.issuer).toBe(
          providerId === "discord"
            ? "https://discord.com"
            : "https://accounts.google.com",
        );
        expect(
          await db.membership.findUnique({
            where: { userId_circleId: { userId: user.id, circleId } },
          }),
        ).not.toBeNull();
      }
    } finally {
      provider.validateAuthorizationCode = oldValidate;
      provider.getUserInfo = oldInfo;
    }
  });
}
