import { supportInboxRoute } from "@/lib/support-request";
export const GET = (request: Request) => supportInboxRoute(request, true);
export const POST = GET;
