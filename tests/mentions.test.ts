import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MentionText } from "@/components/mentions/mention-text";
import { CommentMarkdown } from "@/components/social/comment-markdown";
import {
  editMentionText,
  insertMention,
  mentionDisplay,
  mentionQuery,
  mentionTarget,
  mentionText,
  mentionToken,
  readMentions,
} from "@/lib/mentions";

const eddie = {
  id: "eddie",
  name: "Eddie Smith",
  initials: "ES",
  image: null,
  circleId: "circle",
};
const token = mentionToken(eddie);

describe("account mentions", () => {
  test("stable references display as names and reject external or malformed targets", () => {
    expect(mentionText(`Hi ${token}!`)).toBe("Hi @Eddie Smith!");
    expect(readMentions(token)[0]).toMatchObject({
      userId: "eddie",
      circleId: "circle",
    });
    expect(
      mentionTarget("//example.com/members/eddie?circle=circle"),
    ).toBeNull();
    expect(mentionTarget("/members/../../api?circle=circle")).toBeNull();
    expect(readMentions("email@example.com @Eddie")).toEqual([]);
    expect(
      readMentions(`\`${token}\`\n\n\`\`\`text\n${token}\n\`\`\`\n${token}`),
    ).toHaveLength(1);
    expect(readMentions(`\\${token}`)).toEqual([]);
    expect(readMentions(`\`\`\`text\n${token}`)).toEqual([]);
  });

  test("typing, replacing, deleting, and pasting preserve only untouched identities", () => {
    const body = `Hi ${token}, meet ${token}.`;
    expect(
      editMentionText(body, "Hello @Eddie Smith, meet @Eddie Smith."),
    ).toBe(`Hello ${token}, meet ${token}.`);
    expect(editMentionText(body, "Hi @Eddie Jones, meet @Eddie Smith.")).toBe(
      `Hi @Eddie Jones, meet ${token}.`,
    );
    expect(editMentionText(body, "Hi , meet @Eddie Smith.")).toBe(
      `Hi , meet ${token}.`,
    );
    expect(editMentionText(body, "")).toBe("");
    expect(editMentionText(token, "@Eddie Smith!")).toBe(`${token}!`);
    expect(editMentionText(token, "!@Eddie Smith")).toBe(`!${token}`);
  });

  test("autocomplete handles full names, mid-text insertion, and existing mentions", () => {
    expect(mentionQuery("hi @Eddie S", 11)).toEqual({
      start: 3,
      end: 11,
      query: "Eddie S",
    });
    expect(mentionQuery("email@example.com", 17)).toBeNull();
    expect(mentionQuery("`@Eddie", 7)).toBeNull();
    expect(mentionQuery(`${token} `, 13)).toBeNull();
    expect(mentionQuery("@Ed", -1)).toBeNull();
    const inserted = insertMention(`Hi @Ed, see ${token}`, 3, 6, eddie);
    expect(inserted.value).toBe(`Hi ${token} , see ${token}`);
    expect(mentionDisplay(inserted.value).spans).toHaveLength(2);
    expect(inserted.caret).toBe(16);
  });

  test("renders safe internal links in plain text and Markdown without remote navigation", () => {
    for (const component of [MentionText, CommentMarkdown]) {
      const html = renderToStaticMarkup(
        // biome-ignore lint/correctness/noChildrenProp: required children are typed on these components
        createElement(component, { children: token }),
      );
      expect(html).toContain('href="/members/eddie?circle=circle"');
      expect(html).toContain("@Eddie Smith");
      expect(html).not.toContain('target="_blank"');
    }
    const html = renderToStaticMarkup(
      createElement(MentionText, {
        // biome-ignore lint/correctness/noChildrenProp: required children are typed on this component
        children: mentionToken({ ...eddie, name: '<script>"&' }),
      }),
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
