import { expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration database.");

mock.module("server-only", () => ({}));
let active: { user: { id: string }; session: { id: string } } | null = null;
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: async () => active } },
}));
const { getPrisma } = await import("@/lib/prisma");
const { POST } = await import("@/app/api/push/native/route");
const { checkNativePushReceipts, sendNativePush } = await import(
  "@/lib/native-push"
);
const db = getPrisma();

test("native push ownership, rotation, tickets, stale receipts, opt-out and revocation", async () => {
  const users = [randomUUID(), randomUUID()];
  const sessions = users.map(() => randomUUID());
  const installationKey = randomUUID();
  const firstToken = `ExponentPushToken[${randomUUID()}]`;
  const newToken = `ExpoPushToken[${randomUUID()}]`;
  const ticketId = randomUUID();
  const send = (
    action: string,
    token?: string,
    key = installationKey,
    origin = "http://localhost",
  ) =>
    POST(
      new Request("http://localhost/api/push/native", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action,
          installationKey: key,
          token,
          viewerId: active?.user.id ?? users[0],
        }),
      }),
    );
  const setViewer = (index: number) => {
    active = { user: { id: users[index] }, session: { id: sessions[index] } };
  };
  const original = globalThis.fetch;
  let issued = 0;
  try {
    for (const [i, id] of users.entries()) {
      await db.user.create({
        data: {
          id,
          email: `${id}@example.invalid`,
          name: "Device owner",
          sessions: {
            create: {
              id: sessions[i],
              token: randomUUID(),
              expiresAt: new Date(Date.now() + 86400000),
            },
          },
        },
      });
    }
    expect((await send("status")).status).toBe(401);
    setViewer(0);
    expect(
      (
        await send(
          "register",
          firstToken,
          installationKey,
          "https://elsewhere.invalid",
        )
      ).status,
    ).toBe(403);
    expect((await send("register", "https://untrusted.invalid")).status).toBe(
      400,
    );
    expect(await (await send("register", firstToken)).json()).toEqual({
      subscribed: true,
    });
    setViewer(1);
    expect(await (await send("status")).json()).toEqual({ subscribed: false });
    expect((await send("register", firstToken, randomUUID())).status).toBe(409);
    await send("remove");
    setViewer(0);
    expect(await (await send("status")).json()).toEqual({ subscribed: true });
    globalThis.fetch = Object.assign(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body));
        if (String(url) === "https://exp.host/--/api/v2/push/send") {
          expect(request).toHaveLength(1);
          expect(request[0].data.recipientId).toBe(users[0]);
          expect(request[0].to).toBe(issued === 0 ? firstToken : newToken);
          return Response.json({
            data: [{ status: "ok", id: `${ticketId}-${++issued}` }],
          });
        }
        expect(String(url)).toBe("https://exp.host/--/api/v2/push/getReceipts");
        return Response.json({
          data: Object.fromEntries(
            request.ids.map((id: string) => [
              id,
              { status: "error", details: { error: "DeviceNotRegistered" } },
            ]),
          ),
        });
      },
      original,
    );
    const payload = {
      title: "Update",
      body: "Somebody reviewed your proof.",
      url: "/notifications",
    };
    expect(await sendNativePush(users[1], payload)).toEqual({
      sent: 0,
      failed: 0,
      removed: 0,
    });
    expect((await sendNativePush(users[0], payload)).sent).toBe(1);
    expect(
      await db.nativePushReceipt.count({
        where: { ticketId: `${ticketId}-1` },
      }),
    ).toBe(1);
    await send("refresh", newToken);
    await checkNativePushReceipts(new Date(Date.now() + 16 * 60000));
    expect(await (await send("status")).json()).toEqual({ subscribed: true });
    expect((await sendNativePush(users[0], payload)).sent).toBe(1);
    await checkNativePushReceipts(new Date(Date.now() + 16 * 60000));
    expect(await (await send("status")).json()).toEqual({ subscribed: false });
    await send("refresh", newToken);
    expect(await (await send("status")).json()).toEqual({ subscribed: false });
    await send("register", newToken);
    setViewer(1);
    await send("register", newToken);
    expect((await sendNativePush(users[0], payload)).sent).toBe(0);
    await db.session.delete({ where: { id: sessions[1] } });
    expect(
      await db.nativePushDevice.count({ where: { token: newToken } }),
    ).toBe(0);
  } finally {
    globalThis.fetch = original;
    active = null;
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
});
