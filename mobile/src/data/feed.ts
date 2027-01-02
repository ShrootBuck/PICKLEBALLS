import type { FeedPage, FeedPost } from "../../../lib/social-types";

// Keep a bad row from taking the rest of a member's profile down with it.
export function feedPosts(pages: (FeedPage | undefined)[]) {
  const posts = new Map<string, FeedPost>();
  for (const page of pages) {
    if (!Array.isArray(page?.items)) continue;
    for (const post of page.items) {
      if (!post?.id || !post.author?.id) continue;
      const key = `${post.kind}:${post.id}`;
      if (posts.has(key)) continue;
      if (Array.isArray(post.mediaIds)) posts.set(key, post);
    }
  }
  return [...posts.values()];
}

export type Reply = {
  id: string;
  body: string;
  author: FeedPost["author"];
  createdAt: string;
  updatedAt?: string;
  mediaIds: string[];
  likedByMe: boolean;
  likeCount: number;
  reviewDecision?: "APPROVED" | "CHALLENGED" | null;
};

export type ReplyPage = { replies: Reply[]; hasMore: boolean };

export const olderReplies = (page: ReplyPage) =>
  page.hasMore ? (page.replies.at(-1)?.id ?? null) : null;

export function discussionReplies(pages: (ReplyPage | undefined)[]) {
  // Prefer the copy on the newer page during a live boundary change.
  const rows = new Map<string, Reply>();
  for (const page of pages)
    for (const row of page?.replies ?? [])
      if (!rows.has(row.id)) rows.set(row.id, row);
  return Array.from(rows.values()).reverse();
}

// A new post can push the last row on page one past the old page-two cursor.
// Deletions can also invalidate a reply cursor or remove a whole page. Walk
// from the newest page so only a contiguous prefix decides the next read.
export function pageBoundary<T>(
  cursors: string[],
  pages: { data?: T }[],
  next: (page: T) => string | null,
) {
  for (const [index, cursor] of cursors.entries()) {
    const page = pages[index]?.data;
    if (!page) break;
    const expected = next(page);
    if (expected !== cursor) {
      return {
        index,
        cursor:
          expected && !cursors.slice(0, index).includes(expected)
            ? expected
            : null,
      };
    }
  }
  return null;
}
