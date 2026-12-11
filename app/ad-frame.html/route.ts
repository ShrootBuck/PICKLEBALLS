import {
  type AdUnit,
  adFrameOrigin,
  adUnits,
  fixtureAdFrameOrigin,
} from "@/lib/web-ads";

export function GET(request: Request) {
  const unit = new URL(request.url).searchParams.get("unit");
  if (!unit || !Object.hasOwn(adUnits, unit))
    return new Response(null, { status: 404 });
  const host = request.headers.get("host");
  const fixture = process.env.PB_TEST_DATABASE === "disposable-docker";
  const origin = fixture ? fixtureAdFrameOrigin : adFrameOrigin;
  // Old browser sessions may still request the embed on the application host.
  if (host === "pickle-balls.com" || (fixture && host === "localhost:3317")) {
    return Response.redirect(`${origin}/ad-frame.html?unit=${unit}`, 307);
  }
  if (
    host !== new URL(origin).host ||
    (!fixture && process.env.NODE_ENV !== "production")
  ) {
    return new Response(null, { status: 404 });
  }

  const { key, width, height } = adUnits[unit as AdUnit];
  // Local browser fixtures use a sample creative from the disposable fixture server.
  const source = !fixture
    ? `https://bicea.org/${unit === "native" ? "21" : "22"}/${key}`
    : "http://127.0.0.1:3318/fixture-ad.js";
  // The provider deletes window.atOptions after reading it. A global var cannot be deleted.
  const tag =
    unit === "native"
      ? `<div id="container-${key}"></div><script async data-cfasync="false" src="${source}"></script>`
      : `<script>window.atOptions = ${JSON.stringify({ key, format: "iframe", width, height, params: {} })}</script><script data-cfasync="false" src="${source}"></script>`;
  // Each placement has its own document on the dedicated ad origin.
  // Only the rendered height crosses back into the application document.
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Advertisement</title>
<style>*{box-sizing:border-box}body{margin:0;color:#eee;font:14px system-ui;display:flow-root}iframe,img{display:block;max-width:100%}</style>
<body><script>
// The banner loader inserts an empty, full-height iframe before the creative arrives.
function hasCreative(doc) {
  if (!doc || !doc.body) return false;
  return Boolean(doc.body.innerText.trim() || Array.from(doc.querySelectorAll("a[href],img,video,canvas")).some(el => {
    const box = el.getBoundingClientRect();
    return box.width > 8 && box.height > 8 && (el.tagName !== "IMG" || el.naturalWidth > 8);
  }));
}
function reportHeight() {
  let ready = hasCreative(document);
  if (!ready) {
    for (const frame of document.querySelectorAll("iframe")) {
      if (frame.contentDocument) ready = hasCreative(frame.contentDocument);
      else ready = frame.matches("[src]") && frame.getBoundingClientRect().height > 8;
      if (ready) break;
    }
  }
  const height = ready ? Math.ceil(document.body.getBoundingClientRect().height) : 0;
  parent.postMessage({ type: "pb-ad-height", height }, "${fixture ? "http://localhost:3317" : "https://pickle-balls.com"}");
  return ready;
}
new ResizeObserver(reportHeight).observe(document.body);
// Filling the nested frame does not resize the outer document.
const pending = setInterval(() => { if (reportHeight()) clearInterval(pending); }, 250);
setTimeout(() => clearInterval(pending), 15000);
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
