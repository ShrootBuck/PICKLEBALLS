import { adminBannerRoute } from "@/lib/banners";

type Context = { params: Promise<{ id: string }> };
export const PATCH = (request: Request, context: Context) =>
  adminBannerRoute(request, context.params);
export const DELETE = PATCH;
