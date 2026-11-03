import Link from "next/link";
import { Fragment } from "react";
import { readMentions } from "@/lib/mentions";
import { zedUserId } from "@/lib/zed";

export function MentionText({ children }: { children: string }) {
  const mentions = readMentions(children);
  let offset = 0;
  return (
    <>
      {mentions.map((mention) => {
        const before = children.slice(offset, mention.start);
        offset = mention.end;
        return (
          <Fragment key={mention.start}>
            {before}
            {mention.userId === zedUserId ? (
              <span className="mention-link" title="Zed, the group AI">
                {mention.label}
              </span>
            ) : (
              <Link
                className="mention-link"
                href={`/members/${mention.userId}?circle=${mention.circleId}`}
                prefetch={false}
              >
                {mention.label}
              </Link>
            )}
          </Fragment>
        );
      })}
      {children.slice(offset)}
    </>
  );
}
