import { instrumentRoute } from "@/lib/analytics/route";
import { adminBannerRoute } from "@/lib/banners";

const handleGET = (request: Request) => adminBannerRoute(request);
const handlePOST = handleGET;

export const GET = instrumentRoute("/api/superadmin/banners", handleGET);
export const POST = instrumentRoute("/api/superadmin/banners", handlePOST);
