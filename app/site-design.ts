import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

const inter = localFont({
  src: [
    { path: "./fonts/InterVariable.woff2", weight: "100 900", style: "normal" },
    {
      path: "./fonts/InterVariable-Italic.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  variable: "--font-inter",
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

const commitMono = localFont({
  src: [
    {
      path: "./fonts/CommitMono-VF.woff2",
      weight: "200 700",
      style: "normal",
    },
    {
      path: "./fonts/CommitMono-VF.woff2",
      weight: "200 700",
      style: "italic",
    },
  ],
  variable: "--font-commit-mono",
  preload: false,
  display: "swap",
  fallback: ["monospace"],
  adjustFontFallback: false,
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  minimumScale: 1,
  viewportFit: "cover",
  themeColor: "#111113",
  colorScheme: "dark",
  interactiveWidget: "resizes-visual",
};

export const metadata: Metadata = {
  title: { default: "Pickle Balls", template: "%s · Pickle Balls" },
  description:
    "Productivity for student groups. Plan tasks, build habits, and stay connected in a private circle of classmates and friends.",
  applicationName: "Pickle Balls",
  other: { "google-adsense-account": "ca-pub-8155668136254247" },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Pickle Balls",
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
    date: false,
    address: false,
    email: false,
  },
  openGraph: {
    title: "Pickle Balls · Make progress. Together.",
    siteName: "Pickle Balls",
    locale: "en_US",
    description:
      "Productivity for student groups. Plan tasks, build habits, and stay connected in a private circle of classmates and friends.",
    type: "website",
    images: [
      {
        url: "/social/pickle-balls-pink-v1.png",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "Pickle Balls. Make progress. Together. Productivity for student groups, with two pink balls on a blush background.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Pickle Balls · Make progress. Together.",
    description:
      "Productivity for student groups. Plan tasks, build habits, and stay connected in a private circle of classmates and friends.",
    images: [
      {
        url: "/social/pickle-balls-pink-v1.png",
        alt: "Pickle Balls. Make progress. Together. Productivity for student groups, with two pink balls on a blush background.",
      },
    ],
  },
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "https://pickle-balls.com",
  ),
};

export const siteClassName = `dark ${inter.variable} ${commitMono.variable} antialiased`;
