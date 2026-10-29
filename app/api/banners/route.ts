import { instrumentRoute } from "@/lib/analytics/route";
import { bannerResponse, bannerSnapshot } from "@/lib/banners";

const handleGET = () => bannerResponse(() => bannerSnapshot());

export const GET = instrumentRoute("/api/banners", handleGET);
