import type { ReactNode } from "react";
import type { SupportMessage } from "@/lib/support-chat";

type Node = NonNullable<SupportMessage["rich_content"]>;
type ContentNode = NonNullable<Node["content"]>[number];

function safeLink(href: unknown) {
  if (typeof href !== "string") return undefined;
  try {
    const url = new URL(href);
    return ["https:", "http:", "mailto:"].includes(url.protocol)
      ? href
      : undefined;
  } catch {
    return undefined;
  }
}

/** Render a bounded subset of TipTap as React nodes, never vendor-supplied HTML. */
function renderNode(node: ContentNode, key: string, depth = 0): ReactNode {
  if (depth > 12) return null;
  if (!node || typeof node !== "object") return null;
  const children = (Array.isArray(node.content) ? node.content : [])
    .slice(0, 500)
    .map((child, index) => renderNode(child, `${key}-${index}`, depth + 1));
  if (node.type === "text") {
    let content: ReactNode = typeof node.text === "string" ? node.text : "";
    for (const mark of Array.isArray(node.marks) ? node.marks : []) {
      if (!mark || typeof mark !== "object") continue;
      if (mark.type === "bold") content = <strong>{content}</strong>;
      if (mark.type === "italic") content = <em>{content}</em>;
      if (mark.type === "code") content = <code>{content}</code>;
      if (mark.type === "strike") content = <s>{content}</s>;
      if (mark.type === "underline") content = <u>{content}</u>;
      if (mark.type === "link") {
        const href = safeLink(mark.attrs?.href);
        if (href)
          content = (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              {content}
            </a>
          );
      }
    }
    return <span key={key}>{content}</span>;
  }
  if (node.type === "hardBreak") return <br key={key} />;
  if (node.type === "bulletList")
    return (
      <ul key={key} className="list-disc pl-4">
        {children}
      </ul>
    );
  if (node.type === "orderedList")
    return (
      <ol key={key} className="list-decimal pl-4">
        {children}
      </ol>
    );
  if (node.type === "listItem") return <li key={key}>{children}</li>;
  if (node.type === "image") {
    const href = safeLink(node.attrs?.src);
    return href ? (
      <a
        key={key}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="underline"
      >
        {(typeof node.attrs?.alt === "string" && node.attrs.alt) ||
          "View attached image"}
      </a>
    ) : null;
  }
  if (node.type === "paragraph") return <p key={key}>{children}</p>;
  return <div key={key}>{children}</div>;
}

export function SupportMessageBody({ message }: { message: SupportMessage }) {
  return (
    <div className="flex flex-col gap-2 whitespace-pre-wrap wrap-anywhere">
      {message.rich_content?.type === "doc" &&
      Array.isArray(message.rich_content.content) &&
      message.rich_content.content?.length
        ? message.rich_content.content
            .slice(0, 500)
            .map((node, index) => renderNode(node, String(index)))
        : message.content}
    </div>
  );
}
