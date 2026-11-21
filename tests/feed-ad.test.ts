import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedAd } from "@/components/social/feed-ad";

test("the feed reserves the ad height so AdSense leaves the scroll container sized to the viewport", () => {
  const html = renderToStaticMarkup(createElement(FeedAd, { nonce: "test" }));
  const slot = html.match(/<ins\b[^>]*>/)?.[0];
  expect(slot).toBeDefined();
  expect(slot).toMatch(/height:[1-9]\d*px/);
  expect(slot).toContain("width:100%");
  expect(slot).not.toContain('data-ad-format="auto"');
  expect(slot).not.toContain('data-full-width-responsive="true"');
});
