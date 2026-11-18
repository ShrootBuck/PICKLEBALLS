import { beforeEach, expect, mock, test } from "bun:test";
import { memoryAdapter } from "better-auth/adapters/memory";

mock.module("server-only", () => ({}));
const database: Record<string, Record<string, unknown>[]> = {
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
mock.module("@/lib/prisma", () => ({ getPrisma: () => ({}) }));
const bootstrap: (string | null)[] = [];
mock.module("@/lib/bootstrap", () => ({
  ensureBootstrapMembership: async (_id: string, discordId: string | null) => {
    bootstrap.push(discordId);
  },
}));
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET =
  "social-test-secret-that-is-long-enough-for-better-auth";
process.env.APPLE_CLIENT_ID = "test-apple";
process.env.APPLE_CLIENT_SECRET = "test-apple-secret";
process.env.GOOGLE_CLIENT_ID = "test-google-client";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
const { auth } = await import("@/lib/auth");
type Provider = "apple" | "google" | "discord";
const profiles: Record<
  Provider,
  { id: string; name: string; email: string; emailVerified: boolean }
> = {
  apple: {
    id: "apple-subject",
    name: "Apple Member",
    email: "member@privaterelay.appleid.com",
    emailVerified: true,
  },
  google: {
    id: "google-user",
    name: "Google Name",
    email: "friend@example.com",
    emailVerified: true,
  },
  discord: {
    id: "discord-user",
    name: "Circle Name",
    email: "friend@example.com",
    emailVerified: true,
  },
};
const origin = "http://localhost:3000";
function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .filter((value) => !value.includes("Max-Age=0"))
    .map((value) => value.split(";")[0])
    .join("; ");
}
async function start(
  provider: Provider,
  cookie = "",
  path = "sign-in/social",
  requestOrigin = origin,
) {
  return auth.handler(
    new Request(`${origin}/api/auth/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: requestOrigin,
        cookie,
      },
      body: JSON.stringify({
        provider,
        requestSignUp: true,
        callbackURL: path === "link-social" ? "/settings" : "/",
        errorCallbackURL: "/sign-in?error=oauth",
      }),
    }),
  );
}
async function finish(provider: Provider, started: Response, cookie = "") {
  expect(started.status).toBe(200);
  const url = new URL((await started.json()).url);
  const state = url.searchParams.get("state");
  if (!state) throw new Error("Missing OAuth state");
  if (provider === "apple") {
    expect(url.origin).toBe("https://appleid.apple.com");
    expect(url.searchParams.get("response_mode")).toBe("form_post");
    const posted = await auth.handler(
      new Request(`${origin}/api/auth/callback/apple`, {
        method: "POST",
        headers: { origin: "https://appleid.apple.com" },
        body: new URLSearchParams({ state, code: "test-code" }),
      }),
    );
    expect(posted.status).toBe(302);
    return auth.handler(
      new Request(posted.headers.get("location") ?? "", {
        headers: {
          cookie: [cookie, cookies(started)].filter(Boolean).join("; "),
        },
      }),
    );
  }
  return auth.handler(
    new Request(
      `${origin}/api/auth/callback/${provider}?code=test-code&state=${encodeURIComponent(state ?? "")}`,
      {
        headers: {
          cookie: [cookie, cookies(started)].filter(Boolean).join("; "),
        },
      },
    ),
  );
}
async function login(provider: Provider) {
  return finish(provider, await start(provider));
}
async function session(response: Response) {
  return auth.api.getSession({
    headers: new Headers({ cookie: cookies(response) }),
  });
}
beforeEach(async () => {
  for (const rows of Object.values(database)) rows.length = 0;
  bootstrap.length = 0;
  for (const provider of ["google", "discord"] as const) {
    profiles[provider].email = "friend@example.com";
    profiles[provider].emailVerified = true;
  }
  const context = await auth.$context;
  context.skipCSRFCheck = false;
  context.skipOriginCheck = false;
  for (const provider of await context.socialProviders) {
    if (
      provider.id !== "apple" &&
      provider.id !== "google" &&
      provider.id !== "discord"
    )
      continue;
    const id = provider.id as Provider;
    provider.validateAuthorizationCode = async () => ({
      accessToken: "test-access-token",
    });
    provider.getUserInfo = async () => ({
      user: {
        name: profiles[id].name,
        email: profiles[id].email,
        emailVerified: profiles[id].emailVerified,
      },
      data: { ...profiles[id], sub: profiles[id].id },
    });
  }
});

for (const provider of ["apple", "google", "discord"] as const) {
  test(`${provider} registers without an invite and returns to the same account`, async () => {
    const first = await login(provider);
    expect(first.status).toBe(302);
    expect(first.headers.get("location")).toBe("/");
    const original = await session(first);
    const second = await session(await login(provider));
    expect(second?.user.id).toBe(original?.user.id);
    expect(database.user).toHaveLength(1);
    expect(database.account).toHaveLength(1);
    expect(database.account[0].issuer).toBe(
      provider === "discord"
        ? "https://discord.com"
        : provider === "apple"
          ? "https://appleid.apple.com"
          : "https://accounts.google.com",
    );
    expect(bootstrap).toEqual([null]);
  });
}

test("Google initiation requests only basic identity and binds callback with state and PKCE", async () => {
  const response = await start("google");
  const url = new URL((await response.json()).url);
  expect(url.origin).toBe("https://accounts.google.com");
  expect(url.searchParams.get("redirect_uri")).toBe(
    `${origin}/api/auth/callback/google`,
  );
  expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual([
    "email",
    "openid",
    "profile",
  ]);
  expect(url.searchParams.get("prompt")).toBe("select_account");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
  expect(url.searchParams.get("state")).toBeTruthy();
});

test("verified matching emails automatically share the existing user and preserve its labels", async () => {
  const first = await session(await login("discord"));
  // Existing accounts may have Discord metadata from earlier auth versions.
  database.user[0].discordId = profiles.discord.id;
  database.user[0].discordUsername = "friend";
  const second = await session(await login("google"));
  expect(second?.user.id).toBe(first?.user.id);
  expect(second?.user.name).toBe("Circle Name");
  expect(second?.user.discordId).toBe(profiles.discord.id);
  expect(database.user).toHaveLength(1);
  expect(database.account).toHaveLength(2);
  expect(new Set(database.account.map((row) => row.userId)).size).toBe(1);
});

for (const unverified of ["existing", "incoming"] as const) {
  test(`automatic email linking rejects an unverified ${unverified} identity`, async () => {
    if (unverified === "existing") profiles.discord.emailVerified = false;
    await login("discord");
    if (unverified === "incoming") profiles.google.emailVerified = false;
    const denied = await login("google");
    expect(denied.headers.get("location")).toContain("account_not_linked");
    expect(database.account).toHaveLength(1);
    expect(database.user).toHaveLength(1);
  });
}

test("explicit connection supports different emails and both logins retain the original account", async () => {
  profiles.discord.email = "friend@custom.example";
  profiles.google.email = "friend@gmail.com";
  const discordLogin = await login("discord");
  const original = await session(discordLogin);
  database.user[0].discordId = profiles.discord.id;
  database.user[0].discordUsername = "friend";
  const cookie = cookies(discordLogin);
  const linked = await finish(
    "google",
    await start("google", cookie, "link-social"),
    cookie,
  );
  expect(linked.headers.get("location")).toBe("/settings");
  expect(database.user).toHaveLength(1);
  expect(database.account).toHaveLength(2);
  for (const provider of ["google", "discord"] as const) {
    const returning = await session(await login(provider));
    expect(returning?.user.id).toBe(original?.user.id);
    expect(returning?.user.name).toBe(original?.user.name);
    expect(returning?.user.email).toBe("friend@custom.example");
    expect(returning?.user.discordId).toBe(profiles.discord.id);
  }
  expect(
    (await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id,
  ).toBe(original?.user.id);
});

test("connecting cannot take a provider identity already owned by another account", async () => {
  profiles.google.email = "someoneelse@gmail.com";
  await login("google");
  const discordLogin = await login("discord");
  const cookie = cookies(discordLogin);
  const before = database.account.map((row) => ({ ...row }));
  const denied = await finish(
    "google",
    await start("google", cookie, "link-social"),
    cookie,
  );
  expect(denied.headers.get("location")).toContain(
    "account_already_linked_to_different_user",
  );
  expect(database.user).toHaveLength(2);
  expect(database.account).toEqual(before);
});

test("connection requires a recent authenticated session and same origin", async () => {
  expect((await start("google", "", "link-social")).status).toBe(401);
  const discordLogin = await login("discord");
  const cookie = cookies(discordLogin);
  expect(
    (await start("google", cookie, "link-social", "https://evil.example"))
      .status,
  ).toBe(403);
  database.session[0].createdAt = new Date(Date.now() - 10 * 60_000);
  const stale = await start("google", cookie, "link-social");
  expect(stale.status).toBe(403);
  expect((await stale.json()).code).toBe("SESSION_NOT_FRESH");
  expect(database.account).toHaveLength(1);
});

test("explicit connection also requires the incoming provider to verify its email", async () => {
  profiles.google.emailVerified = false;
  profiles.google.email = "unverified@example.com";
  const discordLogin = await login("discord");
  const cookie = cookies(discordLogin);
  const denied = await finish(
    "google",
    await start("google", cookie, "link-social"),
    cookie,
  );
  expect(denied.headers.get("location")).toContain("unable_to_link_account");
  expect(database.account).toHaveLength(1);
});

test("unlinking a private-relay Apple login revokes its token before forgetting it", async () => {
  const cookie = cookies(await login("discord"));
  await finish("apple", await start("apple", cookie, "link-social"), cookie);
  const account = database.account.find((row) => row.providerId === "apple");
  expect(account?.userId).toBe(database.user[0].id);
  expect(account?.accessToken).not.toBe("test-access-token");
  const originalFetch = globalThis.fetch;
  let status = 503;
  let revoked: URLSearchParams | undefined;
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://appleid.apple.com/auth/revoke");
      revoked = new URLSearchParams(String(init?.body));
      return new Response(null, { status });
    },
    originalFetch,
  );
  try {
    const unlink = () =>
      auth.handler(
        new Request(`${origin}/api/auth/unlink-account`, {
          method: "POST",
          headers: { "content-type": "application/json", origin, cookie },
          body: JSON.stringify({ accountId: account?.id }),
        }),
      );
    expect((await unlink()).ok).toBe(false);
    expect(database.account).toHaveLength(2);
    status = 200;
    expect((await unlink()).ok).toBe(true);
    expect(revoked?.get("token")).toBe("test-access-token");
    expect(database.account.map((row) => row.providerId)).toEqual(["discord"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a verified email match cannot attach a provider to the fictional review peer", async () => {
  const email = "sample@app-review.invalid";
  database.user.push({
    id: "app-review-peer-test",
    name: "Riley",
    email,
    emailVerified: true,
  });
  profiles.google.email = email;
  const result = await login("google");
  expect(await session(result)).toBeNull();
  expect(database.account).toHaveLength(0);
  expect(database.session).toHaveLength(0);
});

test("even a stale provider row cannot open a session for a fictional review peer", async () => {
  const peerId = "app-review-peer-test";
  database.user.push({
    id: peerId,
    name: "Riley",
    email: profiles.google.email,
    emailVerified: true,
  });
  database.account.push({
    id: "stale-peer-account",
    providerId: "google",
    issuer: "https://accounts.google.com",
    accountId: profiles.google.id,
    userId: peerId,
  });
  const result = await login("google");
  expect(await session(result)).toBeNull();
  expect(database.session).toHaveLength(0);
});
