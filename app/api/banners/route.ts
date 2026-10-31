import { bannerResponse, bannerSnapshot } from "@/lib/banners";

const handleGET = () => bannerResponse(() => bannerSnapshot());

export const GET = handleGET;
