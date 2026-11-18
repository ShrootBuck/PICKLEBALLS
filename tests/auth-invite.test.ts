import { beforeEach, expect, mock, test } from "bun:test";
import { memoryAdapter } from "better-auth/adapters/memory";

mock.module("server-only", () => ({}));
const database = {
  user: [],
  session: [],
  account: [],
  verification: [],
  rateLimit: [],
};
mock.module("@better-auth/prisma-adapter", () => ({
  prismaAdapter: () => memoryAdapter(database),
}));
mock.module("better-auth/next-js", () => ({
  nextCookies: () => ({ id: "test-cookies" }),
}));
const redeemed: string[] = [];
const released: unknown[] = [];
mock.module("@/lib/prisma", () => ({
  getPrisma: () => ({
    membership: { findUnique: async () => null },
    invite: {
      updateMany: async (args: unknown) => {
        released.push(args);
        return { count: 1 };
      },
    },
  }),
}));
mock.module("@/lib/bootstrap", () => ({
  ensureBootstrapMembership: async () => null,
}));
mock.module("@/lib/invites", () => ({
  // Bun shares module mocks across test files, so keep the full export list.
  hashInviteToken: (token: string) => token,
  reserveInvite: async () => ({ inviteId: "invite", claimNonce: "nonce" }),
  findReservedInvite: async (id: string, nonce: string) =>
    id === "invite" && nonce === "nonce" ? { id, circleId: "circle" } : null,
  redeemReservedInvite: async (_id: string, _nonce: string, userId: string) => {
    redeemed.push(userId);
  },
}));
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET =
  "test-secret-that-is-long-enough-for-better-auth";
process.env.APPLE_CLIENT_ID = "test-apple";
process.env.APPLE_CLIENT_SECRET = "test-apple-secret";
process.env.GOOGLE_CLIENT_ID = "test-google";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
const { auth } = await import("@/lib/auth");

beforeEach(() => {
  database.rateLimit.length = 0;
});

for (const providerId of ["discord", "google", "apple"]) {
  test(`${providerId} callback redeems a reserved invite after registration and returning sign-in`, async () => {
    redeemed.length = 0;
    const context = await auth.$context;
    const providers = await context.socialProviders;
    const discord = providers.find((provider) => provider.id === providerId);
    if (!discord) throw new Error("Discord provider missing");
    discord.validateAuthorizationCode = async () => ({
      accessToken: "test-token",
    });
    discord.getUserInfo = async () => ({
      user: {
        name: "Test Friend",
        email: `${providerId}-friend@example.com`,
        emailVerified: true,
      },
      data: { id: `${providerId}-test-user`, sub: `${providerId}-test-user` },
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const start = await auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/social", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://localhost:3000",
          },
          body: JSON.stringify({
            provider: providerId,
            callbackURL: "/",
            requestSignUp: true,
            additionalData: { inviteToken: "test-invite" },
          }),
        }),
      );
      expect(start.status).toBe(200);
      const { url } = await start.json();
      const state = new URL(url).searchParams.get("state");
      if (!state) throw new Error("OAuth state missing");
      const cookies = start.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; ");
      const callback = await auth.handler(
        new Request(
          `http://localhost:3000/api/auth/callback/${providerId}?code=test-code&state=${encodeURIComponent(state)}`,
          {
            headers: { cookie: cookies },
          },
        ),
      );
      expect(callback.status).toBe(302);
      expect(redeemed).toHaveLength(attempt + 1);
      expect(
        callback.headers
          .getSetCookie()
          .some((cookie) => cookie.includes("circle")),
      ).toBe(true);
    }
    expect(redeemed[0]).toBe(redeemed[1]);
  });
}

for (const provider of ["google", "discord", "apple"]) {
  test(`${provider} cancellation releases only its own reserved invite for retry`, async () => {
    released.length = 0;
    const started = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/social", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          provider,
          callbackURL: "/",
          errorCallbackURL: "/join/test?error=oauth",
          requestSignUp: true,
          additionalData: { inviteToken: "test-invite" },
        }),
      }),
    );
    const url = new URL((await started.json()).url);
    const state = url.searchParams.get("state");
    const cookie = started.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const cancelled = await auth.handler(
      new Request(
        `http://localhost:3000/api/auth/callback/${provider}?error=access_denied&state=${state}`,
        { headers: { cookie } },
      ),
    );
    expect(cancelled.status).toBe(302);
    expect(cancelled.headers.get("location")).toContain("/join/test");
    expect(released).toEqual([
      {
        where: { id: "invite", claimNonce: "nonce", usedAt: null },
        data: { claimNonce: null, claimExpiresAt: null },
      },
    ]);
    released.length = 0;
    await auth.handler(
      new Request(
        `http://localhost:3000/api/auth/callback/${provider}?error=access_denied&state=invalid`,
      ),
    );
    expect(released).toEqual([]);
  });
}
