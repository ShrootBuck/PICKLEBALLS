import { adminBannerRoute } from "@/lib/banners";

type Context = { params: Promise<{ id: string }> };
const handlePATCH = (request: Request, context: Context) =>
  adminBannerRoute(request, context.params);
const handleDELETE = handlePATCH;

export const PATCH = handlePATCH;
export const DELETE = handleDELETE;
