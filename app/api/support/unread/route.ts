import { instrumentRoute } from "@/lib/analytics/route";
import { isSuperAdmin } from "@/lib/super-admin";
import { supportCounts } from "@/lib/support";
import { supportActor, supportResponse } from "@/lib/support-request";

const handleGET = (request: Request) =>
  supportResponse(async () => {
    const actor = await supportActor(request);
    const admin = await isSuperAdmin(actor.userId);
    const [own, team] = await Promise.all([
      supportCounts(actor),
      admin ? supportCounts({ ...actor, admin: true }) : null,
    ]);
    return { unread: own.unread, teamUnread: team?.unread ?? 0, admin };
  });

export const GET = instrumentRoute("/api/support/unread", handleGET);
