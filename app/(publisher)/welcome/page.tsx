import type { Metadata } from "next";
import { headers } from "next/headers";
import { WebAd } from "@/components/ads/web-ad";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: { absolute: "Pickle Balls · Make progress. Together." },
  alternates: { canonical: "/" },
};

export default async function WelcomePage() {
  const showAds =
    (await headers()).has("x-publisher-nonce") ||
    process.env.PB_TEST_DATABASE === "disposable-docker";
  return <LandingPage banner={showAds && <WebAd placement="banner" />} />;
}
