import { siteClassName } from "@/app/site-design";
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
import "../globals.css";

export { metadata, viewport } from "@/app/site-design";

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
      className={siteClassName}
      suppressHydrationWarning
    >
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
