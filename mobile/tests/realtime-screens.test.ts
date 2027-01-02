import { expect, test } from "bun:test";
import type { MobileToday } from "../../lib/mobile-types";
import type { FeedPost } from "../../lib/social-types";
import {
  discussionReplies,
  olderReplies,
  pageBoundary,
  type Reply,
  type ReplyPage,
} from "../src/data/feed";
import {
  addReply,
  applyVerdict,
  optimisticLike,
  optimisticRead,
  patchOnSave,
  saveTask,
} from "../src/data/optimistic";
import { ReadCache } from "../src/data/read-cache";

const timeline = "/api/feed?filter=timeline";
const detail = "/api/mobile/post?kind=proof&id=p";
const thread = "/api/replies?targetType=POST&targetId=p";
const inbox = "/api/notifications";

function replies(...ids: string[]): ReplyPage {
  return {
    replies: ids.map(
      (id) => ({ id, body: id, likedByMe: false, likeCount: 0 }) as Reply,
    ),
    hasMore: true,
  };
}

test("a live prepend shifts each cursor in turn and a shorter feed drops superseded pages", () => {
  const page = (last: string | null) => ({ data: { last } });
  const last = (p: { last: string | null }) => p.last;
  expect(pageBoundary(["b", "d"], [page("a"), page("d")], last)).toEqual({
    index: 0,
    cursor: "a",
  });
  expect(pageBoundary(["a", "d"], [page("a"), page("c")], last)).toEqual({
    index: 1,
    cursor: "c",
  });
  expect(pageBoundary(["a", "c"], [page("a"), page("c")], last)).toBeNull();
  expect(pageBoundary(["a", "c"], [page("a"), page(null)], last)).toEqual({
    index: 1,
    cursor: null,
  });
  expect(pageBoundary(["a", "c"], [page("a"), {}], last)).toBeNull();
});

test("reply boundary deletions reconnect to the next remaining id and overlap prefers the current copy", () => {
  const latest = replies("4", "3");
  const older = replies("3", "1");
  older.replies[0].body = "outdated";
  expect(pageBoundary(["2"], [{ data: latest }, {}], olderReplies)).toEqual({
    index: 0,
    cursor: "3",
  });
  expect(discussionReplies([latest, older]).map((item) => item.body)).toEqual([
    "1",
    "3",
    "4",
  ]);
  expect(olderReplies({ ...latest, hasMore: false })).toBeNull();
});

async function loaded(rows: Record<string, unknown>) {
  const cache = new ReadCache(async (path) => rows[path]);
  cache.watch(Object.keys(rows));
  await cache.invalidate();
  return cache;
}

test("the saved comment appears once even if the socket or another edit wins the race", async () => {
  const rows = { [thread]: replies("old") };
  const cache = await loaded(rows);
  const saved = replies("new").replies[0];
  const commit = patchOnSave<ReplyPage>(cache, thread);
  commit((page) => addReply(page, saved));
  const first = cache.get(thread)?.data as ReplyPage;
  expect(first).toEqual(replies("new", "old"));
  expect(addReply(first, saved)).toBe(first);
  const late = patchOnSave<ReplyPage>(cache, thread);
  rows[thread] = replies("another", "new", "old");
  await cache.invalidate(["comments"]);
  late((page) => addReply(page, replies("obsolete").replies[0]));
  expect(cache.get(thread)?.data).toBe(rows[thread]);
});

test("task saves normalize new dates, preserve proof metadata and never resurrect a missing edit", () => {
  const empty = { tasks: [] } as unknown as MobileToday;
  const task = {
    id: "task",
    title: "Read",
    day: "2027-01-15T00:00:00.000Z",
    dueAt: "2027-01-16T07:00:00.000Z",
    status: "OPEN" as const,
  };
  const today = saveTask(empty, task, true);
  expect(today.tasks).toEqual([{ ...task, day: "2027-01-15", proof: null }]);
  expect(saveTask(empty, task, false)).toBe(empty);
  today.tasks[0].proof = { id: "proof", reviewStatus: "PENDING" };
  const edit = saveTask(today, { ...task, title: "Write" }, false);
  expect(edit.tasks).toEqual([{ ...today.tasks[0], title: "Write" }]);
});

test("like updates every copy once and a failed save never overwrites a newer server event", async () => {
  const post = {
    id: "p",
    kind: "proof" as const,
    likedByMe: false,
    likeCount: 2,
  };
  const other = { ...post, kind: "streak" };
  const rows = { [timeline]: { items: [other, post] }, [detail]: post };
  const cache = await loaded(rows);
  const undo = optimisticLike(cache, post, true);
  optimisticLike(cache, post, true);
  expect(cache.get(detail)?.data).toMatchObject({
    likedByMe: true,
    likeCount: 3,
  });
  expect(cache.get(timeline)?.data).toMatchObject({
    items: [other, { likedByMe: true, likeCount: 3 }],
  });
  rows[detail] = { ...post, likeCount: 5 };
  await cache.invalidatePath(detail);
  undo();
  expect(cache.get(detail)?.data).toBe(rows[detail]);
  expect(cache.get(timeline)?.data).toEqual(rows[timeline]);
});

test("out of order reply failures roll back just the changed row", async () => {
  const cache = await loaded({ [thread]: replies("a", "b") });
  const first = optimisticLike(cache, { id: "a" }, true);
  const second = optimisticLike(cache, { id: "b" }, true);
  first();
  expect(cache.get(thread)?.data).toMatchObject({
    replies: [{ likeCount: 0 }, { likeCount: 1 }],
  });
  second();
  expect(cache.get(thread)?.data).toEqual(replies("a", "b"));
});

test("notification reads update the shared inbox count and preserve notifications that arrive while saving", async () => {
  const unread = (id: string) => ({ id, readAt: null });
  const rows = {
    [inbox]: { notifications: [unread("a"), unread("b")], unreadCount: 2 },
  };
  const cache = await loaded(rows);
  const undo = optimisticRead(cache, "a");
  expect(cache.get(inbox)?.data).toMatchObject({ unreadCount: 1 });
  optimisticRead(cache, "a");
  expect(cache.get(inbox)?.data).toMatchObject({ unreadCount: 1 });
  undo();
  expect(cache.get(inbox)?.data).toBe(rows[inbox]);
  const undoAll = optimisticRead(cache);
  expect(cache.get(inbox)?.data).toMatchObject({ unreadCount: 0 });
  rows[inbox] = { notifications: [unread("c")], unreadCount: 1 };
  await cache.invalidate(["notifications"]);
  undoAll();
  expect(cache.get(inbox)?.data).toBe(rows[inbox]);
});

test("the server verdict takes effect immediately without rolling back a newer approval revision", async () => {
  const post = {
    id: "p",
    canReview: true,
    approvalRevision: 1,
    approvalCount: 0,
  } as FeedPost;
  const newer = { ...post, approvalRevision: 2 };
  const cache = await loaded({
    [timeline]: { items: [post] },
    [detail]: newer,
  });
  const verdict = {
    approvalCount: 1,
    requiredApprovals: 2,
    canReview: false,
    reviewStatus: "PENDING" as const,
  };
  applyVerdict(cache, post, verdict);
  expect(cache.get(timeline)?.data).toMatchObject({ items: [verdict] });
  expect(cache.get(detail)?.data).toBe(newer);
});
