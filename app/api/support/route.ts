import { instrumentRoute } from "@/lib/analytics/route";
import { supportInboxRoute } from "@/lib/support-request";

const handleGET = (request: Request) => supportInboxRoute(request);
const handlePOST = (request: Request) => supportInboxRoute(request);

export const GET = instrumentRoute("/api/support", handleGET);
export const POST = instrumentRoute("/api/support", handlePOST);
