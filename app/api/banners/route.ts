import { bannerResponse, bannerSnapshot } from "@/lib/banners";

export const GET = () => bannerResponse(() => bannerSnapshot());
