import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: { absolute: "Pickle Balls · Make progress. Together." },
  alternates: { canonical: "/" },
};

export default LandingPage;
