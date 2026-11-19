import { useVideoPlayer, VideoView } from "expo-video";
import {
  Expand,
  Heart,
  ImageOff,
  MessageCircle,
  MoreHorizontal,
  Plus,
  ShieldCheck,
  Timer,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  DeviceEventEmitter,
  Image,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { safetyHref } from "../../../lib/moderation-types";
import type {
  FeedPage,
  FeedPost,
  SocialAuthor,
  SocialMember,
} from "../../../lib/social-types";
import {
  formatTimelapseDuration,
  type TimelapseSession,
} from "../../../lib/timelapse-policy";
import { apiOrigin, credentials, request } from "../data/api";
import { useAction, useApp, useResource } from "../data/state";
import {
  Avatar,
  Badge,
  Button,
  Card,
  c,
  Empty,
  Field,
  go,
  Heading,
  IconButton,
  Loading,
  layout,
  Notice,
  Row,
  radius,
  Section,
  Segmented,
  Sheet,
  T,
  useAccent,
} from "../ui/kit";
import { MediaPicker, MoodForm } from "./tasks";

export const targetOf = (kind: FeedPost["kind"]) =>
  ({
    proof: "PROOF",
    "check-in": "CHECK_IN_UPDATE",
    streak: "STREAK_EVENT",
    "screen-time": "SCREEN_TIME",
  })[kind];
export { Avatar };
function Video({
  uri,
  headers,
  mediaId,
}: {
  uri: string;
  headers: Record<string, string>;
  /** Looks up whether this video was recorded in the app as a timelapse. */
  mediaId?: string;
}) {
  const { circle } = useApp();
  const player = useVideoPlayer({ uri, headers });
  const [timelapse, setTimelapse] = useState<TimelapseSession | null>(null);
  useEffect(() => {
    if (!mediaId) return;
    const controller = new AbortController();
    request<{ timelapse?: TimelapseSession | null }>(
      `/api/media/${encodeURIComponent(mediaId)}?playback=1`,
      { circle: circle?.id, signal: controller.signal },
    ).then(
      (ticket) => setTimelapse(ticket.timelapse ?? null),
      () => {},
    );
    return () => controller.abort();
  }, [mediaId, circle?.id]);
  return (
    <View>
      <VideoView
        player={player}
        nativeControls
        style={{ height: 235, borderRadius: radius.control }}
        fullscreenOptions={{ enable: true }}
        allowsPictureInPicture
      />
      {timelapse && (
        <View
          accessibilityLabel={`Recorded in app, ${formatTimelapseDuration(timelapse.activeSeconds)} session`}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingTop: 8,
          }}
        >
          <Timer size={14} color={c.mint} />
          <T size={12} weight="500" color={c.muted}>
            Recorded in app · {formatTimelapseDuration(timelapse.activeSeconds)}{" "}
            session
          </T>
        </View>
      )}
    </View>
  );
}
function Attachment({
  id,
  reportId,
  legacyProof = false,
}: {
  id: string;
  reportId?: string;
  legacyProof?: boolean;
}) {
  const { circle } = useApp();
  const [headers, setHeaders] = useState<Record<string, string>>(),
    [failed, setFailed] = useState(false),
    [expanded, setExpanded] = useState(false);
  const [ratio, setRatio] = useState(1.5);
  useEffect(() => {
    let live = true;
    void credentials(circle?.id).then((value) => {
      if (live) setHeaders(value);
    });
    return () => {
      live = false;
    };
  }, [circle?.id]);
  if (!headers) return <Loading />;
  if (failed)
    return (
      <Row
        title="Media couldn't load"
        icon={ImageOff}
        onPress={() => setFailed(false)}
      />
    );
  const uri = legacyProof
    ? `${apiOrigin}/api/proofs/${encodeURIComponent(id)}/image`
    : reportId
      ? `${apiOrigin}/api/moderation/media/${reportId}/${id}`
      : `${apiOrigin}/api/media/${encodeURIComponent(id)}`;
  const resize = (width: number, height: number) => {
    if (width && height)
      setRatio(Math.max(0.65, Math.min(2.4, width / height)));
  };
  return !legacyProof && id.startsWith("v_") ? (
    <Video uri={uri} headers={headers} mediaId={reportId ? undefined : id} />
  ) : (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Expand photo"
        onPress={() => setExpanded(true)}
      >
        <Image
          accessibilityLabel="Post attachment"
          source={{ uri, headers }}
          resizeMode="contain"
          onLoad={(event) => {
            const dimensions = event.nativeEvent?.source;
            if (dimensions) resize(dimensions.width, dimensions.height);
            else Image.getSize(uri, resize, () => {});
          }}
          onError={() => setFailed(true)}
          style={{
            width: "100%",
            aspectRatio: ratio,
            maxHeight: 480,
            backgroundColor: c.bg,
            borderRadius: radius.control,
            borderWidth: 1,
            borderColor: c.edge,
          }}
        />
        <View
          style={{
            position: "absolute",
            bottom: 8,
            right: 8,
            padding: 7,
            backgroundColor: "#111113cc",
            borderRadius: radius.control,
          }}
        >
          <Expand size={15} color={c.text} />
        </View>
      </Pressable>
      {expanded && (
        <Sheet title="Photo" close={() => setExpanded(false)}>
          <ScrollView
            minimumZoomScale={1}
            maximumZoomScale={4}
            style={{ height: 480 }}
          >
            <Image
              accessibilityLabel="Full photo"
              source={{ uri, headers }}
              resizeMode="contain"
              style={{ width: "100%", height: 480 }}
            />
          </ScrollView>
        </Sheet>
      )}
    </>
  );
}
export function Attachments({
  ids,
  reportId,
}: {
  ids: string[];
  reportId?: string;
}) {
  return (
    <View style={{ gap: 8 }}>
      {ids.map((id) => (
        <Attachment key={id} id={id} reportId={reportId} />
      ))}
    </View>
  );
}
function relative(date: string) {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(date)) / 60000),
  );
  return minutes < 1
    ? "Just now"
    : minutes < 60
      ? `${minutes}m ago`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)}h ago`
        : new Date(date).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          });
}
function weekRange(start: string) {
  const day = (offset: number) => {
    const date = new Date(`${start}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };
  return `${day(0)} to ${day(6)}`;
}
function PostContent({ post }: { post: FeedPost }) {
  const accent = useAccent();
  return (
    <View style={{ gap: 10 }}>
      {post.kind === "proof" && (
        <T size={17} weight="600">
          {post.title}
        </T>
      )}
      {post.kind === "streak" && (
        <T size={17} weight="600">
          {post.streakTitle} · {post.count} days
        </T>
      )}
      {post.kind === "screen-time" && (
        <>
          <T size={17} weight="600">
            {Math.floor(post.dailyAverageMinutes / 60)}h{" "}
            {post.dailyAverageMinutes % 60}m daily average
          </T>
          <T size={13} color={c.muted} style={{ marginTop: -6 }}>
            {weekRange(post.weekStart)}
          </T>
        </>
      )}
      {post.kind === "check-in" && post.valence != null && (
        <T color={accent} weight="500">
          {post.valence < -30
            ? "Feeling low"
            : post.valence > 30
              ? "Feeling good"
              : "Checking in"}
          {post.feelings?.length ? ` · ${post.feelings.join(", ")}` : ""}
        </T>
      )}
      {post.body && <T>{post.body}</T>}
      {post.kind === "proof" && !post.mediaIds.length ? (
        <Attachment id={post.id} legacyProof />
      ) : post.kind === "proof" || post.kind === "check-in" ? (
        <Attachments ids={post.mediaIds} />
      ) : post.kind === "screen-time" ? (
        <Attachments ids={[post.mediaId]} />
      ) : null}
    </View>
  );
}
function Likes({
  type,
  id,
  close,
}: {
  type: string;
  id: string;
  close: () => void;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors[cursors.length - 1];
  const { data, error } = useResource<{
    people: SocialAuthor[];
    nextCursor: string | null;
  }>(
    `/api/likes?targetType=${type}&targetId=${encodeURIComponent(id)}${after ? `&after=${encodeURIComponent(after)}` : ""}`,
  );
  return (
    <Sheet title="Liked by" close={close}>
      {!data ? (
        <Loading error={error} />
      ) : (
        data.people.map((person) => (
          <View key={person.id} style={layout.row}>
            <Avatar person={person} size={32} />
            <T weight="500">{person.name}</T>
          </View>
        ))
      )}
      {after && (
        <Button
          label="Previous"
          onPress={() => setCursors(cursors.slice(0, -1))}
        />
      )}
      {data?.nextCursor && (
        <Button
          label="Next"
          onPress={() => {
            if (data.nextCursor) setCursors([...cursors, data.nextCursor]);
          }}
        />
      )}
    </Sheet>
  );
}
export function Post({
  post,
  detail = false,
}: {
  post: FeedPost;
  detail?: boolean;
}) {
  const { boot, circle } = useApp();
  const a = useAction();
  const [likes, setLikes] = useState(false),
    [remove, setRemove] = useState(false);
  const mine = post.author.id === boot?.viewer?.id;
  return (
    <Card>
      <View style={layout.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${post.author.name}'s profile`}
          onPress={() => go(`/members/${post.author.id}`)}
        >
          <Avatar person={post.author} size={38} />
        </Pressable>
        <View style={layout.flex}>
          <T weight="600">{post.author.name}</T>
          <T size={12} color={c.muted}>
            {relative(post.createdAt)} ·{" "}
            {post.kind === "check-in"
              ? "Check-in"
              : post.kind === "proof"
                ? "Task proof"
                : post.kind === "streak"
                  ? "Streak"
                  : "Screen time"}
          </T>
        </View>
        {post.reviewStatus !== "APPROVED" && (
          <Badge
            tone={post.reviewStatus === "CHALLENGED" ? "danger" : "neutral"}
            label={
              post.reviewStatus === "CHALLENGED"
                ? "Challenged"
                : `${post.approvalCount}/${post.requiredApprovals} approvals`
            }
          />
        )}
        {!mine && (
          <IconButton
            icon={MoreHorizontal}
            label="Report or block"
            onPress={() => go(safetyHref(post.kind, post.id))}
          />
        )}
        {mine && post.kind !== "streak" && (
          <View style={{ marginRight: -8 }}>
            <IconButton
              icon={MoreHorizontal}
              label="Post options"
              onPress={() => setRemove(true)}
            />
          </View>
        )}
      </View>
      <PostContent post={post} />
      <View style={[layout.wrap, { gap: 4, marginLeft: -8 }]}>
        <Button
          compact
          icon={Heart}
          label={post.likedByMe ? "Liked" : "Like"}
          kind="plain"
          selected={post.likedByMe}
          disabled={a.busy}
          onPress={() =>
            a.run(async () => {
              await a.mutate("/api/likes", "PUT", {
                targetType: targetOf(post.kind),
                targetId: post.id,
                liked: !post.likedByMe,
              });
            })
          }
        />
        {post.likeCount > 0 && (
          <Button
            kind="plain"
            compact
            label={`${post.likeCount} ${post.likeCount === 1 ? "like" : "likes"}`}
            onPress={() => setLikes(true)}
          />
        )}
        {!detail && (
          <Button
            compact
            kind="plain"
            icon={MessageCircle}
            label={
              post.commentCount
                ? `${post.commentCount} ${post.commentCount === 1 ? "comment" : "comments"}`
                : "Comment"
            }
            onPress={() => go(`/posts/${post.kind}/${post.id}`)}
          />
        )}
        {!detail && post.canReview && (
          <Button
            compact
            kind="primary"
            icon={ShieldCheck}
            label="Review post"
            onPress={() => go(`/posts/${post.kind}/${post.id}`)}
          />
        )}
      </View>
      <Notice message={a.error} />
      {likes && (
        <Likes
          type={targetOf(post.kind)}
          id={post.id}
          close={() => setLikes(false)}
        />
      )}
      {remove && (
        <Sheet title="Delete this post?" close={() => setRemove(false)}>
          <T color={c.muted}>
            Its attachments and discussion will also be removed.
          </T>
          <Notice message={a.error} />
          <Button
            full
            kind="danger"
            label="Delete post"
            disabled={a.busy}
            onPress={() =>
              a.run(async () => {
                await a.mutate(
                  `/api/content/${post.kind}/${post.id}`,
                  "DELETE",
                  { circleId: circle?.id },
                );
                setRemove(false);
                if (detail) go("/feed");
              })
            }
          />
        </Sheet>
      )}
    </Card>
  );
}
export function Feed({
  review = false,
  memberId,
}: {
  review?: boolean;
  memberId?: string;
}) {
  const query = memberId
    ? `memberId=${encodeURIComponent(memberId)}`
    : `filter=${review ? "review" : "timeline"}`;
  const [cursor, setCursor] = useState<string | null>(null),
    [older, setOlder] = useState<FeedPost[]>([]),
    [mood, setMood] = useState(false);
  const { circle } = useApp();
  const { data, error } = useResource<FeedPage>(`/api/feed?${query}`);
  const page = useResource<FeedPage>(
    cursor ? `/api/feed?${query}&cursor=${encodeURIComponent(cursor)}` : null,
  );
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      "moderation-changed",
      () => {
        setCursor(null);
        setOlder([]);
      },
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    void circle?.id;
    void query;
    setCursor(null);
    setOlder([]);
  }, [circle?.id, query]);
  useEffect(() => {
    if (page.data)
      setOlder((items) => [
        ...new Map(
          [...items, ...(page.data?.items ?? [])].map((post) => [
            `${post.kind}:${post.id}`,
            post,
          ]),
        ).values(),
      ]);
  }, [page.data]);
  const posts = [
    ...new Map(
      [...(data?.items ?? []), ...older].map((post) => [
        `${post.kind}:${post.id}`,
        post,
      ]),
    ).values(),
  ];
  return (
    <>
      {!memberId && (
        <Heading
          title={review ? "Review" : "Feed"}
          detail={
            review ? "Give your circle a thoughtful verdict." : circle?.name
          }
          action={
            review ? undefined : (
              <Button
                icon={Plus}
                kind="primary"
                label="Check in"
                onPress={() => setMood(true)}
              />
            )
          }
        />
      )}
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Notice message={error} />
          {posts.length ? (
            posts.map((post) => (
              <Post key={`${post.kind}:${post.id}`} post={post} />
            ))
          ) : (
            <Empty
              icon={review ? ShieldCheck : MessageCircle}
              title={
                review ? "You're all caught up." : "Your circle starts here."
              }
              detail={
                review
                  ? "New posts will appear when they need a verdict."
                  : "Share a check-in or finish a task to get things going."
              }
            />
          )}
          {(page.data?.nextCursor ?? (!cursor ? data.nextCursor : null)) && (
            <Button
              full
              kind="outline"
              label="Load older posts"
              onPress={() =>
                setCursor(page.data?.nextCursor ?? data.nextCursor)
              }
            />
          )}
          <Notice message={page.error} />
        </>
      )}
      {mood && <MoodForm close={() => setMood(false)} />}
    </>
  );
}
type Reply = {
  id: string;
  body: string;
  author: SocialAuthor;
  createdAt: string;
  mediaIds: string[];
  likedByMe: boolean;
  likeCount: number;
  verdict?: string;
};
function ReplyRow({ reply, type = "REPLY" }: { reply: Reply; type?: string }) {
  const { boot, circle } = useApp();
  const a = useAction();
  const [edit, setEdit] = useState(false),
    [body, setBody] = useState(reply.body),
    [deleting, setDeleting] = useState(false);
  return (
    <Card>
      <View style={layout.row}>
        <Avatar person={reply.author} size={28} />
        <T weight="600" style={{ flexShrink: 1 }} lines={1}>
          {reply.author.name}
        </T>
        <T size={12} color={c.muted} style={layout.flex}>
          {relative(reply.createdAt)}
        </T>
        {reply.verdict && (
          <Badge
            tone={reply.verdict === "APPROVED" ? "success" : "danger"}
            label={reply.verdict === "APPROVED" ? "Approved" : "Challenged"}
          />
        )}
      </View>
      {edit ? (
        <Field
          label="Comment"
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={500}
        />
      ) : (
        <T>{reply.body}</T>
      )}
      <Attachments ids={reply.mediaIds} />
      <View style={[layout.wrap, { gap: 4, marginLeft: -8 }]}>
        <Button
          compact
          kind="plain"
          selected={reply.likedByMe}
          icon={Heart}
          label={String(reply.likeCount)}
          disabled={a.busy}
          onPress={() =>
            a.run(async () => {
              await a.mutate("/api/likes", "PUT", {
                targetType: type,
                targetId: reply.id,
                liked: !reply.likedByMe,
              });
            })
          }
        />
        {reply.author.id !== boot?.viewer?.id &&
          reply.author.id !== "deleted" && (
            <Button
              kind="plain"
              compact
              label="Report or block"
              onPress={() =>
                go(safetyHref(type === "REVIEW" ? "review" : "reply", reply.id))
              }
            />
          )}
        {type === "REPLY" && reply.author.id === boot?.viewer?.id && (
          <>
            <Button
              compact
              kind="plain"
              label={edit ? "Save" : "Edit"}
              disabled={a.busy}
              onPress={() => {
                if (!edit) {
                  setEdit(true);
                  return;
                }
                void a.run(async () => {
                  await a.mutate(`/api/replies/${reply.id}`, "PATCH", { body });
                  setEdit(false);
                });
              }}
            />
            <Button
              compact
              kind="danger"
              label={deleting ? "Confirm delete" : "Delete"}
              disabled={a.busy}
              onPress={() => {
                if (!deleting) {
                  setDeleting(true);
                  return;
                }
                void a.run(async () => {
                  await a.mutate(`/api/content/reply/${reply.id}`, "DELETE", {
                    circleId: circle?.id,
                  });
                });
              }}
            />
          </>
        )}
      </View>
      <Notice message={a.error} />
    </Card>
  );
}
export function PostDetail({ kind, id }: { kind: string; id: string }) {
  const { data: post, error } = useResource<FeedPost>(
    `/api/mobile/post?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`,
  );
  return post ? (
    <>
      {post.kind === "proof" && post.replacementId && (
        <Button
          label="View replacement proof"
          onPress={() => go(`/posts/proof/${post.replacementId}`)}
        />
      )}
      <Post post={post} detail />
      {post.kind === "proof" && post.previousAttemptId && (
        <Button
          label="View earlier attempt"
          onPress={() => go(`/posts/proof/${post.previousAttemptId}`)}
        />
      )}
      <Discussion type={targetOf(post.kind)} id={post.id} post={post} />
      {post.kind === "check-in" && post.legacyCommentCount > 0 && (
        <Discussion type="CHECK_IN" id={post.checkInId} />
      )}
    </>
  ) : (
    <Loading error={error} />
  );
}
export function Discussion({
  type,
  id,
  post,
}: {
  type: string;
  id: string;
  post?: FeedPost;
}) {
  const base = `/api/replies?targetType=${type}&targetId=${encodeURIComponent(id)}`;
  const [before, setBefore] = useState<string | null>(null),
    [older, setOlder] = useState<Reply[]>([]);
  const { data, error } = useResource<{
    replies: Reply[];
    verdicts?: Reply[];
    hasMore: boolean;
  }>(base);
  const next = useResource<{ replies: Reply[]; hasMore: boolean }>(
    before ? `${base}&before=${before}` : null,
  );
  const [body, setBody] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [decision, setDecision] = useState("COMMENT");
  const a = useAction();
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      "moderation-changed",
      () => {
        setBefore(null);
        setOlder([]);
      },
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    void base;
    setBefore(null);
    setOlder([]);
  }, [base]);
  useEffect(() => {
    if (next.data)
      setOlder((rows) => [
        ...new Map(
          [...rows, ...(next.data?.replies ?? [])].map((row) => [row.id, row]),
        ).values(),
      ]);
  }, [next.data]);
  const replies = [
    ...new Map(
      [...(data?.replies ?? []), ...older].map((row) => [row.id, row]),
    ).values(),
  ];
  return (
    <Section title="Conversation">
      <Card>
        {post?.canReview && (
          <Segmented
            value={decision}
            onChange={setDecision}
            options={[
              { value: "COMMENT", label: "Comment" },
              { value: "APPROVED", label: "Approve" },
              { value: "CHALLENGED", label: "Challenge" },
            ]}
          />
        )}
        <Field
          label={decision === "COMMENT" ? "Comment" : "Your verdict"}
          multiline
          maxLength={500}
          placeholder={
            decision === "COMMENT"
              ? "Add to the conversation…"
              : "Explain your verdict…"
          }
          value={body}
          onChangeText={setBody}
        />
        <MediaPicker value={ids} onChange={setIds} />
        <Notice message={a.error} />
        <Button
          kind="primary"
          label={
            a.busy
              ? "Sending…"
              : decision === "COMMENT"
                ? "Post comment"
                : "Submit verdict"
          }
          disabled={
            a.busy || (!body.trim() && (decision !== "COMMENT" || !ids.length))
          }
          onPress={() =>
            a.run(async () => {
              if (decision === "COMMENT")
                await a.mutate("/api/replies", "POST", {
                  targetType: type,
                  targetId: id,
                  body,
                  mediaIds: ids,
                });
              else if (post?.kind === "proof")
                await a.mutate(`/api/proofs/${id}/review/media`, "POST", {
                  note: body,
                  decision,
                  mediaIds: ids,
                });
              else if (post)
                await a.mutate("/api/post-reviews/media", "POST", {
                  kind: post.kind,
                  id,
                  revision:
                    "approvalRevision" in post ? post.approvalRevision : 0,
                  note: body,
                  decision,
                  mediaIds: ids,
                });
              setBody("");
              setIds([]);
              setDecision("COMMENT");
            })
          }
        />
      </Card>
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          {data.verdicts?.map((reply) => (
            <ReplyRow key={reply.id} type="REVIEW" reply={reply} />
          ))}
          {replies.map((reply) => (
            <ReplyRow key={reply.id} reply={reply} />
          ))}
          {!replies.length && !data.verdicts?.length && (
            <T color={c.muted}>Start the conversation.</T>
          )}
          {(next.data?.hasMore ?? data.hasMore) && (
            <Button
              kind="outline"
              label="Older comments"
              onPress={() => setBefore(replies.at(-1)?.id ?? null)}
            />
          )}
        </>
      )}
      <Notice message={next.error} />
    </Section>
  );
}
export function Members() {
  const { data, error } = useResource<SocialMember[]>("/api/mobile/members");
  return (
    <>
      <Heading
        title="Your circle"
        detail="The people keeping you accountable."
      />
      {!data ? (
        <Loading error={error} />
      ) : (
        <Card list>
          {data.map((member) => (
            <Row
              key={member.id}
              left={<Avatar person={member} size={40} />}
              title={member.name}
              detail={[
                `${member.tasks.filter((t) => t.status === "VERIFIED").length}/${member.tasks.length} tasks verified`,
                member.role === "OWNER" ? "Owner" : "Member",
                member.note,
              ]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => go(`/members/${member.id}`)}
            />
          ))}
        </Card>
      )}
    </>
  );
}
