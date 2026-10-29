import { instrumentRoute } from "@/lib/analytics/route";
import { supportThreadRoute } from "@/lib/support-request";

type Context = { params: Promise<{ id: string }> };
const handleGET = (request: Request, context: Context) =>
  supportThreadRoute(request, context.params, true);
const handlePOST = handleGET;
const handlePATCH = handleGET;

export const GET = instrumentRoute("/api/superadmin/support/[id]", handleGET);
export const POST = instrumentRoute("/api/superadmin/support/[id]", handlePOST);
export const PATCH = instrumentRoute(
  "/api/superadmin/support/[id]",
  handlePATCH,
);
