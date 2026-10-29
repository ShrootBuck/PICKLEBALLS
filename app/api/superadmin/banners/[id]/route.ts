import { instrumentRoute } from "@/lib/analytics/route";
import { adminBannerRoute } from "@/lib/banners";

type Context = { params: Promise<{ id: string }> };
const handlePATCH = (request: Request, context: Context) =>
  adminBannerRoute(request, context.params);
const handleDELETE = handlePATCH;

export const PATCH = instrumentRoute(
  "/api/superadmin/banners/[id]",
  handlePATCH,
);
export const DELETE = instrumentRoute(
  "/api/superadmin/banners/[id]",
  handleDELETE,
);
