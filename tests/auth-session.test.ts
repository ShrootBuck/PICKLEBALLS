import {
  afterEach,
  beforeEach,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";
import { createHmac } from "node:crypto";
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
mock.module("@/lib/prisma", () => ({ getPrisma: () => ({}) }));
mock.module("@/lib/bootstrap", () => ({
  ensureBootstrapMembership: async () => null,
}));
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET =
  "session-test-secret-that-is-long-enough-for-better-auth";
const { auth } = await import("@/lib/auth");
const day = 86_400_000;
const start = new Date("2026-10-22T12:00:00Z").getTime();
let cookie: string;

beforeEach(async () => {
  setSystemTime(start);
  for (const rows of Object.values(database)) rows.length = 0;
  const context = await auth.$context;
  // Better Auth skips these by default in NODE_ENV=test. Exercise production
  // origin protection as well as the session lifecycle.
  context.skipCSRFCheck = false;
  context.skipOriginCheck = false;
  const user = {
    id: "session-user",
    name: "Session Test",
    email: "session@example.com",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  database.user.push(user);
  const session = await context.internalAdapter.createSession(user.id);
  if (!session) throw new Error("Session missing");
  const signature = createHmac("sha256", context.secret)
    .update(session.token)
    .digest("base64");
  cookie = `${context.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`;
});
afterEach(() => setSystemTime());

function request(method = "GET", origin = "http://localhost:3000") {
  return auth.handler(
    new Request("http://localhost:3000/api/auth/get-session", {
      method,
      headers: { cookie, origin },
    }),
  );
}

test("a session and its browser cookie renew for more than a year without another sign-in", async () => {
  const id = database.session[0].id;
  const createdAt = database.session[0].createdAt;
  for (let elapsed = 1; elapsed <= 400; elapsed++) {
    setSystemTime(start + elapsed * day);
    const read = await request();
    expect((await read.json()).needsRefresh).toBe(true);
    const renewed = await request("POST");
    expect(renewed.status).toBe(200);
    const data = await renewed.json();
    expect(new Date(data.session.expiresAt).getTime()).toBe(
      start + (elapsed + 365) * day,
    );
    const header = renewed.headers
      .getSetCookie()
      .find((value) => value.startsWith("pickle-balls.session_token="));
    expect(header).toContain("Max-Age=31536000");
    expect(header).toContain("HttpOnly");
    expect(header?.toLowerCase()).toContain("samesite=lax");
    if (!header) throw new Error("Renewal cookie missing");
    cookie = header.split(";")[0];
  }
  expect(database.session).toHaveLength(1);
  expect(database.session[0].id).toBe(id);
  // Renewals must not make sensitive actions consider an old login fresh.
  expect(database.session[0].createdAt).toEqual(createdAt);
});

test("server reads cannot extend expiry without updating the browser cookie", async () => {
  setSystemTime(start + 2 * day);
  const expiry = database.session[0].expiresAt;
  expect(
    await auth.api.getSession({ headers: new Headers({ cookie }) }),
  ).not.toBeNull();
  const read = await request();
  expect((await read.json()).needsRefresh).toBe(true);
  expect(read.headers.getSetCookie()).toHaveLength(0);
  expect(database.session[0].expiresAt).toEqual(expiry);
  const renewed = await request("POST");
  expect(renewed.headers.getSetCookie().length).toBeGreaterThan(0);
  const again = await request("POST");
  expect(again.headers.getSetCookie()).toHaveLength(0);
});

test("an existing seven-day session adopts the new lifetime on renewal", async () => {
  database.session[0].expiresAt = new Date(start + 7 * day);
  const renewed = await request("POST");
  expect(new Date((await renewed.json()).session.expiresAt).getTime()).toBe(
    start + 365 * day,
  );
  expect(renewed.headers.getSetCookie().join(";")).toContain(
    "Max-Age=31536000",
  );
});

test("expired sessions cannot be revived", async () => {
  setSystemTime(start + 366 * day);
  expect(await (await request("POST")).json()).toBeNull();
  expect(database.session).toHaveLength(0);
});

test("revocation immediately blocks reads and renewal with the old cookie", async () => {
  database.session.length = 0;
  expect(await (await request()).json()).toBeNull();
  expect(await (await request("POST")).json()).toBeNull();
});

test("cross-origin renewal cannot extend a session", async () => {
  setSystemTime(start + 2 * day);
  const expiry = database.session[0].expiresAt;
  expect((await request("POST", "https://untrusted.example")).status).toBe(403);
  expect(database.session[0].expiresAt).toEqual(expiry);
});
