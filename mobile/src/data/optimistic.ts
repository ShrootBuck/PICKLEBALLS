import type { MobileToday } from "../../../lib/mobile-types";
import type { FeedPage, FeedPost, SocialTask } from "../../../lib/social-types";
import type { Reply, ReplyPage } from "./feed";
import type { ReadCache } from "./read-cache";

type Likeable = Pick<FeedPost, "id" | "likedByMe" | "likeCount">;

function editRow<T>(
  rows: T[],
  matches: (item: T) => boolean,
  edit: (item: T) => T,
) {
  const index = rows.findIndex(matches);
  if (index < 0) return rows;
  const changed = edit(rows[index]);
  if (changed === rows[index]) return rows;
  const copy = [...rows];
  copy[index] = changed;
  return copy;
}

function patchPost(
  cache: ReadCache,
  target: Pick<FeedPost, "kind" | "id">,
  edit: (post: FeedPost) => FeedPost,
) {
  const matches = (row: FeedPost) =>
    row?.id === target.id && row.kind === target.kind;
  cache.patchCache(
    (path) =>
      path.startsWith("/api/feed?") || path.startsWith("/api/mobile/post?"),
    (data) => {
      const page = data as FeedPost | FeedPage;
      if (!page || typeof page !== "object") return page;
      if ("items" in page) {
        if (!Array.isArray(page.items)) return page;
        const items = editRow(page.items, matches, edit);
        return items === page.items ? page : { ...page, items };
      }
      return matches(page) ? edit(page) : page;
    },
  );
}

// Capture each changed row independently. A late failure may only undo our
// own edit, never a fresh server response or someone else's optimistic change.
export function optimisticLike(
  cache: ReadCache,
  target: Pick<FeedPost, "kind" | "id"> | Pick<Reply, "id">,
  liked: boolean,
) {
  const original = new WeakMap<Likeable, Likeable>();
  const change = <T extends Likeable>(row: T): T => {
    if (row.likedByMe === liked) return row;
    const copy = {
      ...row,
      likedByMe: liked,
      likeCount: Math.max(0, row.likeCount + (liked ? 1 : -1)),
    };
    original.set(copy, row);
    return copy;
  };
  const patch = (edit: <T extends Likeable>(row: T) => T) => {
    if ("kind" in target) return patchPost(cache, target, edit);
    cache.patchCache(
      (path) => path.startsWith("/api/replies?"),
      (data) => {
        const page = data as ReplyPage;
        const replies = editRow(
          page.replies,
          (row) => row.id === target.id,
          edit,
        );
        return replies === page.replies ? page : { ...page, replies };
      },
    );
  };
  patch(change);
  return () =>
    patch(
      <T extends Likeable>(row: T) =>
        (original.get(row) as T | undefined) ?? row,
    );
}

export type Inbox = {
  notifications: {
    id: string;
    title: string;
    body: string;
    readAt: string | null;
    data: { url?: string } | null;
  }[];
  unreadCount: number;
};

export function optimisticRead(cache: ReadCache, id?: string) {
  const inbox = (path: string) => path === "/api/notifications";
  const stamp = new Date().toISOString();
  let before: Inbox | undefined;
  let after: Inbox | undefined;
  cache.patchCache(inbox, (data) => {
    const page = data as Inbox;
    let marked = 0;
    const notifications = page.notifications.map((row) => {
      if (row.readAt || (id && row.id !== id)) return row;
      marked++;
      return { ...row, readAt: stamp };
    });
    if (!marked) return page;
    before = page;
    after = {
      ...page,
      notifications,
      unreadCount: Math.max(0, page.unreadCount - marked),
    };
    return after;
  });
  return () =>
    cache.patchCache(inbox, (data) => (data === after ? before : data));
}

export type VerdictResult = Pick<
  FeedPost,
  "canReview" | "reviewStatus" | "approvalCount" | "requiredApprovals"
>;

// Apply the server's actual verdict immediately. Thresholds can change while
// reviewing, so don't infer a successful approval from the local button tap.
export function applyVerdict(
  cache: ReadCache,
  post: FeedPost,
  result: VerdictResult,
) {
  patchPost(cache, post, (row) =>
    row.canReview && row.approvalRevision === post.approvalRevision
      ? {
          ...row,
          reviewStatus: result.reviewStatus,
          canReview: result.canReview,
          approvalCount: result.approvalCount,
          requiredApprovals: result.requiredApprovals,
        }
      : row,
  );
}

// The HTTP response and our own socket event can arrive in either order.
// Only fold a save into the exact snapshot we submitted against. If a live
// refresh won the race, let the normal mutation recheck reconcile the result.
export function patchOnSave<T>(cache: ReadCache, path: string) {
  const before = cache.get(path)?.data;
  return (edit: (page: T) => T) => {
    if (before === undefined) return;
    cache.patchCache(
      (key) => key === path,
      (current) => (current === before ? edit(before as T) : current),
    );
  };
}

export type SavedReply = Omit<Reply, "likeCount" | "likedByMe">;
export function addReply(page: ReplyPage, reply: SavedReply) {
  if (page.replies.some((row) => row.id === reply.id)) return page;
  return {
    ...page,
    replies: [{ likeCount: 0, likedByMe: false, ...reply }, ...page.replies],
  };
}

export type SavedTask = Pick<
  SocialTask,
  "id" | "title" | "day" | "dueAt" | "status"
>;

export function saveTask(today: MobileToday, task: SavedTask, isNew: boolean) {
  const tasks = editRow(
    today.tasks,
    (row) => row.id === task.id,
    (row) => ({
      ...row,
      title: task.title,
      status: task.status,
    }),
  );
  if (tasks !== today.tasks) return { ...today, tasks };
  if (!isNew) return today;
  const added: SocialTask = {
    id: task.id,
    title: task.title,
    status: task.status,
    dueAt: task.dueAt,
    day: task.day.slice(0, 10),
    proof: null,
  };
  return { ...today, tasks: [...today.tasks, added] };
}
