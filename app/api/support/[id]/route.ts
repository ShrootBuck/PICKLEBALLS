import { instrumentRoute } from "@/lib/analytics/route";
import { supportThreadRoute } from "@/lib/support-request";

type Context = { params: Promise<{ id: string }> };
const handleGET = (request: Request, context: Context) =>
  supportThreadRoute(request, context.params);
const handlePOST = handleGET;
const handlePATCH = handleGET;

export const GET = instrumentRoute("/api/support/[id]", handleGET);
export const POST = instrumentRoute("/api/support/[id]", handlePOST);
export const PATCH = instrumentRoute("/api/support/[id]", handlePATCH);
