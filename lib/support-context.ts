import { type SupportContext, supportPagePath } from "@/lib/support-types";

// Called only in the browser. Keep diagnostics limited to reproduction details.
export function collectSupportContext(
  source: string,
  errorId?: string,
): SupportContext {
  const installed =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return {
    page: supportPagePath(source),
    browser: navigator.userAgent.slice(0, 500),
    viewport: `${window.innerWidth} x ${window.innerHeight}`,
    screen: `${window.screen.width} x ${window.screen.height}`,
    pixelRatio: window.devicePixelRatio,
    language: navigator.language.slice(0, 100),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    displayMode: installed
      ? "Installed app"
      : window.matchMedia("(display-mode: fullscreen)").matches
        ? "Fullscreen"
        : "Browser",
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "Reduce"
      : "No preference",
    ...(errorId && /^[a-zA-Z0-9_-]{1,100}$/.test(errorId) ? { errorId } : {}),
  };
}
