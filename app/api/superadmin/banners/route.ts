import { adminBannerRoute } from "@/lib/banners";

export const GET = (request: Request) => adminBannerRoute(request);
export const POST = GET;
