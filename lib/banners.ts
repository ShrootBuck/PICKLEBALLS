import "server-only";

import { jsonError, readJson } from "@/lib/api";
import { auth } from "@/lib/auth";
import { dispatchBannerPushes } from "@/lib/banner-push";
import {
  type Banner,
  type BannerSnapshot,
  bannerInputSchema,
} from "@/lib/banner-types";
import { DomainError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";
import { hasSameOrigin } from "@/lib/request-origin";
import { isSuperAdmin } from "@/lib/super-admin-policy";
import { serializable } from "@/lib/transaction";

const bannerSelect = {
  id: true,
  message: true,
  color: true,
  dismissible: true,
  startsAt: true,
  endsAt: true,
  updatedAt: true,
} as const;

export async function bannerSnapshot(admin = false): Promise<BannerSnapshot> {
  const rows = await getPrisma().banner.findMany({
    where: admin ? undefined : { endsAt: { gt: new Date() } },
    select: bannerSelect,
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  });
  return {
    serverTime: Date.now(),
    banners: rows.map(
      (row): Banner => ({
        ...row,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }),
    ),
  };
}

export async function bannerResponse(
  work: () => Promise<unknown>,
  status = 200,
) {
  let response: Response;
  try {
    response = Response.json(await work(), { status });
  } catch (error) {
    response = jsonError(error);
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

export function adminBannerRoute(
  request: Request,
  params?: Promise<{ id: string }>,
) {
  return bannerResponse(
    async () => {
      if (request.method !== "GET" && !hasSameOrigin(request))
        throw new DomainError("Bad origin.", 403);
      const session = await auth.api.getSession({ headers: request.headers });

      if (!session) throw new DomainError("Sign in first.", 401);
      if (!(await isSuperAdmin(session.user.id)))
        throw new DomainError("Not found.", 404);
      if (request.method === "GET") return bannerSnapshot(true);
      const id = params ? (await params).id : undefined;
      const prisma = getPrisma();
      if (request.method === "DELETE" && id) {
        await prisma.banner.deleteMany({ where: { id } });
      } else {
        const parsed = bannerInputSchema.safeParse(
          await readJson(request, 8000),
        );
        if (!parsed.success)
          throw new DomainError(parsed.error.issues[0].message);
        if (parsed.data.endsAt.getTime() <= Date.now())
          throw new DomainError("End banner must be in the future.");
        if (id) {
          const result = await prisma.banner.updateMany({
            where: { id },
            data: parsed.data,
          });
          if (!result.count) throw new DomainError("Banner not found.", 404);
          await dispatchBannerPushes(id);
        } else {
          const banner = await serializable(async (tx) => {
            const created = await tx.banner.create({ data: parsed.data });
            // One delivery per enrolled user, regardless of device count,
            // circle membership, category preferences, or banner style.
            const recipients = await tx.user.findMany({
              where: {
                OR: [
                  { pushSubscriptions: { some: {} } },
                  {
                    sessions: {
                      some: {
                        expiresAt: { gt: new Date() },
                        nativePushDevices: { some: {} },
                      },
                    },
                  },
                ],
              },
              select: { id: true },
            });
            await tx.bannerPushDelivery.createMany({
              data: recipients.map(({ id: recipientId }) => ({
                bannerId: created.id,
                recipientId,
              })),
            });
            return created;
          });
          await dispatchBannerPushes(banner.id);
        }
      }
      return bannerSnapshot(true);
    },
    request.method === "POST" ? 201 : 200,
  );
}
