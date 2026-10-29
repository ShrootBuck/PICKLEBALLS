import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SupportMessageBody } from "@/components/support/support-message-body";
import type { SupportMessage } from "@/lib/support-chat";

function render(rich: unknown) {
  const message: SupportMessage = {
    id: "reply",
    content: "Plain text fallback",
    author_type: "human",
    is_private: false,
    created_at: "2026-10-29T10:00:00.000Z",
    rich_content: rich as SupportMessage["rich_content"],
  };
  return renderToStaticMarkup(createElement(SupportMessageBody, { message }));
}

test("support replies escape markup and only render safe links", () => {
  const html = render({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "<script>bad()</script>",
            marks: [{ type: "link", attrs: { href: "javascript:bad()" } }],
          },
          {
            type: "text",
            text: "Read more",
            marks: [
              { type: "bold" },
              { type: "link", attrs: { href: "https://example.com/help" } },
            ],
          },
        ],
      },
      { type: "image", attrs: { src: "data:text/html,bad" } },
    ],
  });
  expect(html).not.toContain("javascript:");
  expect(html).not.toContain("data:text/html");
  expect(html).not.toContain("<script>");
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain('href="https://example.com/help"');
  expect(html).toContain("<strong>Read more</strong>");
});

test("malformed rich content falls back or skips invalid nodes without breaking chat", () => {
  expect(render({ type: "doc", content: "invalid" })).toContain(
    "Plain text fallback",
  );
  expect(
    render({
      type: "doc",
      content: [null, { type: "text", text: "Still readable", marks: [null] }],
    }),
  ).toContain("Still readable");
});
