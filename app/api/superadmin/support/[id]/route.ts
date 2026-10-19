import { supportThreadRoute } from "@/lib/support-request";

type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, context: Context) =>
  supportThreadRoute(request, context.params, true);
export const POST = GET;
export const PATCH = GET;
