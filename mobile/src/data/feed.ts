import type { FeedPage, FeedPost } from "../../../lib/social-types";

// A page from an older server can contain a single screen-time mediaId.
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
      else {
        const id =
          post.kind === "screen-time" && "mediaId" in post
            ? post.mediaId
            : undefined;
        posts.set(key, {
          ...post,
          mediaIds: typeof id === "string" ? [id] : [],
        });
      }
    }
  }
  return [...posts.values()];
}
