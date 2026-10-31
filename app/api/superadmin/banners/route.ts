import { adminBannerRoute } from "@/lib/banners";

const handleGET = (request: Request) => adminBannerRoute(request);
const handlePOST = handleGET;

export const GET = handleGET;
export const POST = handlePOST;
