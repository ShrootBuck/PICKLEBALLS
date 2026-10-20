import { BannerManager } from "@/components/super-admin/banner-manager";
import { bannerSnapshot } from "@/lib/banners";
import { requireSuperAdmin } from "@/lib/super-admin";

export const metadata = { title: "Banners" };

export default async function BannersPage() {
  await requireSuperAdmin();
  return <BannerManager initial={await bannerSnapshot(true)} />;
}
