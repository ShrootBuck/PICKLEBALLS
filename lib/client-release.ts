import "server-only";
import { z } from "zod";
import { getPrisma } from "@/lib/prisma";

const tag = z
  .string()
  .regex(/^[a-zA-Z0-9._-]{1,128}$/)
  .nullable();
const iosRelease = z.strictObject({
  version: z
    .string()
    .regex(/^\d{1,5}(?:\.\d{1,5}){0,3}$/)
    .nullable(),
  build: z
    .string()
    .regex(/^\d{1,10}(?:\.\d{1,5}){0,2}$/)
    .nullable(),
  channel: tag,
  runtime: tag,
  updateId: z.union([z.uuid(), z.literal("embedded")]).nullable(),
});
export const webBuild = z
  .string()
  .regex(/^(?:[a-f0-9]{7,64}|development|unknown)$/);
type Observation =
  | ({ platform: "ios" } & z.infer<typeof iosRelease>)
  | { platform: "web"; build: string };

// Installed clients predating reporting still call bootstrap. Never infer a
// version from a user agent, a push registration, or a different session.
export function mobileObservation(header: string | null): Observation {
  if (header && header.length <= 768) {
    try {
      const result = iosRelease.safeParse(JSON.parse(header));
      if (result.success) return { platform: "ios", ...result.data };
    } catch {
      /* Treat malformed values as unreported. */
    }
  }
  return {
    platform: "ios",
    version: null,
    build: null,
    channel: null,
    updateId: null,
    runtime: null,
  };
}

export async function observeRelease(sessionId: string, report: Observation) {
  const { platform, build } = report;
  const { version, channel, updateId, runtime } =
    platform === "ios"
      ? report
      : { version: null, channel: null, updateId: null, runtime: null };
  // Limit timestamp writes on repeated opens but record upgrades immediately.
  // A sign-out racing the report cannot recreate a deleted session.
  await getPrisma().$executeRaw`
    INSERT INTO "ClientRelease" AS c ("sessionId", platform, version, build, channel, "updateId", runtime)
    SELECT id, ${platform}, ${version}, ${build}, ${channel}, ${updateId}, ${runtime}
    FROM "Session" WHERE id = ${sessionId} AND "expiresAt" > CURRENT_TIMESTAMP
    ON CONFLICT ("sessionId", platform) DO UPDATE SET
      version = excluded.version, build = excluded.build, channel = excluded.channel,
      "updateId" = excluded."updateId", runtime = excluded.runtime, "reportedAt" = excluded."reportedAt"
    WHERE c."reportedAt" < CURRENT_TIMESTAMP - interval '15 minutes'
      OR (c.version,c.build,c.channel,c."updateId",c.runtime) IS DISTINCT FROM
         (excluded.version,excluded.build,excluded.channel,excluded."updateId",excluded.runtime)
  `;
}
