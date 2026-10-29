import { instrumentRoute } from "@/lib/analytics/route";
import { supportInboxRoute } from "@/lib/support-request";

const handleGET = (request: Request) => supportInboxRoute(request, true);
const handlePOST = handleGET;

export const GET = instrumentRoute("/api/superadmin/support", handleGET);
export const POST = instrumentRoute("/api/superadmin/support", handlePOST);
