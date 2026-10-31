import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import { SessionRenewal } from "@/components/auth/session-renewal";
import { AppRefreshProvider } from "@/components/layout/app-refresh-provider";
import { GlobalBanners } from "@/components/layout/global-banners";
import { VisualViewportSync } from "@/components/layout/visual-viewport";
import { RegisterSw } from "@/components/pwa/register-sw";
import { AppearanceProvider } from "@/components/settings/appearance-provider";

import { ViewerTimeZoneProvider } from "@/components/time-zone-provider";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { parsePrimaryColor } from "@/lib/appearance";
import { bannerSnapshot } from "@/lib/banners";

import { getPrisma } from "@/lib/prisma";
import { releaseCommit } from "@/lib/release-id";
import { getPageSession } from "@/lib/request";
import "./globals.css";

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
  icons: {
    icon: [
      { url: "/icon", type: "image/png", sizes: "512x512" },
      { url: "/icon", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
    shortcut: "/icon",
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

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getPageSession();
  const user = session
    ? await getPrisma().user.findUnique({
        where: { id: session.user.id },
        select: { primaryColor: true },
      })
    : null;
  const primaryColor = parsePrimaryColor(user?.primaryColor);
  const banners = await bannerSnapshot();
  return (
    <html
      lang="en"
      data-primary-color={primaryColor}
      className={`dark ${inter.variable} ${commitMono.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <link rel="apple-touch-icon" href="/apple-icon" />
      </head>
      <body className="flex h-dvh min-h-0 flex-col overflow-hidden touch-manipulation antialiased">
        <VisualViewportSync />
        <RegisterSw />
        <SessionRenewal />
        <ViewerTimeZoneProvider>
          <AppRefreshProvider
            userId={session?.user.id ?? null}
            version={crypto.randomUUID()}
            release={releaseCommit}
          >
            <AppearanceProvider
              key={session?.user.id ?? "guest"}
              initialColor={primaryColor}
            >
              <TooltipProvider>
                <Toaster>
                  <div
                    data-slot="app-frame"
                    className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                  >
                    <GlobalBanners
                      initial={banners}
                      signedIn={Boolean(session)}
                    />
                    <div
                      data-slot="page-frame"
                      className="min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto"
                    >
                      {children}
                    </div>
                  </div>
                </Toaster>
              </TooltipProvider>
            </AppearanceProvider>
          </AppRefreshProvider>
        </ViewerTimeZoneProvider>
      </body>
    </html>
  );
}
