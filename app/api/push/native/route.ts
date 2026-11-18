import { createHash } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { jsonError, readJson } from "@/lib/api";
import { auth } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { limitAction } from "@/lib/rate-limit";
import { hasSameOrigin } from "@/lib/request-origin";

const key = z.object({
  installationKey: z.uuid(),
  viewerId: z.string().min(1).max(200),
});
const expoToken = z
  .string()
  .regex(/^(?:Expo|Exponent)PushToken\[[a-zA-Z0-9_-]{1,200}\]$/);
const operation = z.discriminatedUnion("action", [
  key.extend({ action: z.literal("register"), token: expoToken }),
  key.extend({ action: z.literal("refresh"), token: expoToken }),
  key.extend({ action: z.literal("status") }),
  key.extend({ action: z.literal("remove") }),
]);

export async function POST(request: Request) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session)
    return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const result = operation.safeParse(await readJson(request, 2048));
    if (!result.success)
      return Response.json(
        { error: "Invalid device registration." },
        { status: 400 },
      );
    const data = result.data;
    if (data.viewerId !== session.user.id)
      return Response.json(
        { error: "Your signed-in account changed." },
        { status: 409 },
      );
    await limitAction(session.user.id, "native-push", 60, 60_000);
    const db = getPrisma().nativePushDevice;
    const installationHash = createHash("sha256")
      .update(data.installationKey)
      .digest("hex");
    const sessionId = session.session.id;
    if (data.action === "status") {
      const existing = await db.findFirst({
        where: { installationHash, sessionId },
        select: { installationHash: true },
      });
      return Response.json({ subscribed: Boolean(existing) });
    }
    if (data.action === "remove") {
      await db.deleteMany({ where: { installationHash, sessionId } });
      return Response.json({ subscribed: false });
    }
    if (data.action === "refresh") {
      // An in-flight OS token update cannot re-enable a device after opting out.
      await db.updateMany({
        where: { installationHash, sessionId, token: { not: data.token } },
        data: { token: data.token },
      });
      return Response.json({ ok: true });
    }
    // Only the installation that knows this independently generated secret can
    // rotate its token or move its registration to a new authenticated session.
    await db.upsert({
      where: { installationHash },
      create: { installationHash, sessionId, token: data.token },
      update: { sessionId, token: data.token },
    });
    return Response.json({ subscribed: true });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return Response.json(
        { error: "This device token is already registered." },
        { status: 409 },
      );
    return jsonError(error);
  }
}
