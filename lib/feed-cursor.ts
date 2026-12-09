import { z } from "zod";
import type { FeedPost } from "@/lib/social-types";

// Posts share one table, ordered by time and then id.
const cursorSchema = z
  .object({
    time: z.string().datetime(),
    id: z.string().min(1).max(100),
    circle: z.string().min(1).max(100),
    member: z.string().max(100),
  })
  .strict();
export type FeedCursor = z.infer<typeof cursorSchema>;

export function encodeFeedCursor(post: FeedPost, circle: string, member = "") {
  return encodeURIComponent(
    JSON.stringify({ time: post.createdAt, id: post.id, circle, member }),
  );
}

export function parseFeedCursor(
  value: string,
  circle: string,
  member = "",
): FeedCursor | null {
  if (value.length > 1500) return null;
  try {
    const result = cursorSchema.safeParse(
      JSON.parse(decodeURIComponent(value)),
    );
    if (
      !result.success ||
      result.data.circle !== circle ||
      result.data.member !== member
    )
      return null;
    return result.data;
  } catch {
    return null;
  }
}

// Newest first, matching the feed query's ordering.
export function compareFeedPosts(
  a: Pick<FeedPost, "createdAt" | "id">,
  b: Pick<FeedPost, "createdAt" | "id">,
) {
  if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt ? -1 : 1;
  if (a.id !== b.id) return a.id > b.id ? -1 : 1;
  return 0;
}
