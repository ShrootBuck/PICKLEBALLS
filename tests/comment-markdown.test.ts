import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CommentMarkdown } from "@/components/social/comment-markdown";

function render(children: string) {
  return renderToStaticMarkup(createElement(CommentMarkdown, { children }));
}

describe("comment Markdown", () => {
  test("formats strikethrough, emphasis, lists, quotes, and code", () => {
    const html = render(
      "~~bear down~~ **forks up** *yes*\n\n> quoted\n\n- first\n- second\n\n`code`",
    );
    expect(html).toContain("<del>bear down</del>");
    expect(html).toContain("<strong>forks up</strong>");
    expect(html).toContain("<em>yes</em>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<li>first</li>");
    expect(html).toContain("<code>code</code>");
  });

  test("keeps ordinary line breaks and literal HTML without executing it", () => {
    const html = render(
      'first\nsecond\n\n<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">',
    );
    expect(html).toContain("first\nsecond");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  test("blocks unsafe links and remote images while allowing safe links", () => {
    const html = render(
      "[bad](javascript:alert%281%29) [data](data:text/html,hello) ![photo](https://example.com/tracker.png) [safe](https://example.com)",
    );
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("tracker.png");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow ugc"');
  });
});
