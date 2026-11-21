import { VisualViewportSync } from "@/components/layout/visual-viewport";
import NotFound from "./(app)/not-found";
import { siteClassName } from "./site-design";
import "./globals.css";

export default function GlobalNotFound() {
  return (
    <html lang="en" className={siteClassName}>
      <body className="h-dvh">
        <VisualViewportSync />
        <div data-slot="page-frame" className="h-full overflow-auto">
          <NotFound />
        </div>
      </body>
    </html>
  );
}
