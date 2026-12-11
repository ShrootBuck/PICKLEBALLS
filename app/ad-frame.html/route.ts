import { type AdUnit, adUnits } from "@/lib/web-ads";

export function GET(request: Request) {
  const unit = new URL(request.url).searchParams.get("unit");
  if (!unit || !Object.hasOwn(adUnits, unit))
    return new Response(null, { status: 404 });
  const live =
    process.env.NODE_ENV === "production" &&
    request.headers.get("host") === "pickle-balls.com";
  const fixture = process.env.PB_TEST_DATABASE === "disposable-docker";
  if (!live && !fixture) return new Response(null, { status: 204 });

  const { key, width, height } = adUnits[unit as AdUnit];
  // Local browser fixtures use a sample creative from the disposable fixture server.
  const source = live
    ? `https://bicea.org/${unit === "native" ? "21" : "22"}/${key}`
    : "http://127.0.0.1:3318/fixture-ad.js";
  const tag =
    unit === "native"
      ? `<div id="container-${key}"></div><script async data-cfasync="false" src="${source}"></script>`
      : `<script>var atOptions = ${JSON.stringify({ key, format: "iframe", width, height, params: {} })}</script><script data-cfasync="false" src="${source}"></script>`;
  // The sandbox gives each copy its own opaque origin, container ID and atOptions.
  // Only the rendered height crosses back into the application document.
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Advertisement</title>
<style>*{box-sizing:border-box}body{margin:0;color:#eee;font:14px system-ui;display:flow-root}iframe,img{display:block;max-width:100%}</style>
<body><script>
new ResizeObserver(() => {
  parent.postMessage({ type: "pb-ad-height", height: Math.ceil(document.body.getBoundingClientRect().height) }, "*");
}).observe(document.body);
</script>${tag}</body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
