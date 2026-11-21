import { headers } from "next/headers";
import { siteClassName } from "@/app/site-design";
import { GlobalBanners } from "@/components/layout/global-banners";
import { VisualViewportSync } from "@/components/layout/visual-viewport";
import { RegisterSw } from "@/components/pwa/register-sw";
import { bannerSnapshot } from "@/lib/banners";
import "../globals.css";

export { metadata, viewport } from "@/app/site-design";

// A separate root document discards third-party scripts when entering the app.
export default async function PublisherLayout({ children }: LayoutProps<"/">) {
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-publisher-nonce");
  const banners = await bannerSnapshot();
  return (
    <html lang="en" className={siteClassName}>
      <head>
        {nonce && (
          <script
            async
            nonce={nonce}
            crossOrigin="anonymous"
            src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8155668136254247"
          />
        )}
      </head>
      <body>
        <VisualViewportSync />
        <RegisterSw />
        <GlobalBanners initial={banners} signedIn={false} />
        <div data-slot="page-frame">{children}</div>
      </body>
    </html>
  );
}
