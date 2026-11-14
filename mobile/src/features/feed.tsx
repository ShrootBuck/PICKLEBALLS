import { useVideoPlayer, VideoView } from "expo-video";
import {
  Expand,
  Heart,
  ImageOff,
  MessageCircle,
  MoreHorizontal,
  Plus,
  ShieldCheck,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, View } from "react-native";
import type {
  FeedPage,
  FeedPost,
  SocialAuthor,
  SocialMember,
} from "../../../lib/social-types";
import { apiOrigin, credentials } from "../data/api";
import { useAction, useApp, useResource } from "../data/state";
import {
  Button,
  Card,
  c,
  Field,
  go,
  Heading,
  IconButton,
  Loading,
  layout,
  Notice,
  Row,
  Section,
  Sheet,
  T,
} from "../ui/kit";
import { MediaPicker, MoodForm } from "./tasks";

export const targetOf = (kind: FeedPost["kind"]) =>
  ({
    proof: "PROOF",
    "check-in": "CHECK_IN_UPDATE",
    streak: "STREAK_EVENT",
    "screen-time": "SCREEN_TIME",
  })[kind];
export function Avatar({
  person,
  size = 37,
}: {
  person: SocialAuthor;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  return person.image && !failed ? (
    <Image
      source={{ uri: person.image }}
      onError={() => setFailed(true)}
      style={{ width: size, height: size, borderRadius: size / 2 }}
    />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.berry,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T color={c.pink} weight="700" size={size / 3}>
        {person.initials}
      </T>
    </View>
  );
}
function Video({
  uri,
  headers,
}: {
  uri: string;
  headers: Record<string, string>;
}) {
  const player = useVideoPlayer({ uri, headers });
  return (
    <VideoView
      player={player}
      nativeControls
      style={{ height: 235, borderRadius: 14 }}
      fullscreenOptions={{ enable: true }}
      allowsPictureInPicture
    />
  );
}
function Attachment({ id }: { id: string }) {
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
  const uri = `${apiOrigin}/api/media/${encodeURIComponent(id)}`;
  const resize = (width: number, height: number) => {
    if (width && height)
      setRatio(Math.max(0.65, Math.min(2.4, width / height)));
  };
  return id.startsWith("v_") ? (
    <Video uri={uri} headers={headers} />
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
            borderRadius: 16,
          }}
        />
        <View
          style={{
            position: "absolute",
            bottom: 10,
            right: 10,
            padding: 8,
            backgroundColor: "#101114bb",
            borderRadius: 18,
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
export function Attachments({ ids }: { ids: string[] }) {
  return (
    <View style={{ gap: 8 }}>
      {ids.map((id) => (
        <Attachment key={id} id={id} />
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
function PostContent({ post }: { post: FeedPost }) {
  return (
    <View style={{ gap: 10 }}>
      {post.kind === "proof" && (
        <T size={19} weight="600">
          {post.title}
        </T>
      )}
      {post.kind === "streak" && (
        <T size={19} weight="600">
          {post.streakTitle} · {post.count} days
        </T>
      )}
      {post.kind === "screen-time" && (
        <>
          <T size={25} weight="700">
            {Math.floor(post.dailyAverageMinutes / 60)}h{" "}
            {post.dailyAverageMinutes % 60}m
          </T>
          <T size={13} color={c.muted}>
            Daily average · Week of {post.weekStart}
          </T>
        </>
      )}
      {post.kind === "check-in" && post.valence != null && (
        <T color={c.pink} weight="600">
          {post.valence < -30
            ? "Feeling low"
            : post.valence > 30
              ? "Feeling good"
              : "Checking in"}
          {post.feelings?.length ? ` · ${post.feelings.join(", ")}` : ""}
        </T>
      )}
      {post.body && <T>{post.body}</T>}
      {post.kind === "proof" || post.kind === "check-in" ? (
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
  const { data, error } = useResource<{
    people?: SocialAuthor[];
    users?: SocialAuthor[];
    items?: SocialAuthor[];
  }>(`/api/likes?targetType=${type}&targetId=${id}`);
  return (
    <Sheet title="Liked by" close={close}>
      {!data ? (
        <Loading error={error} />
      ) : (
        (data.people ?? data.users ?? data.items ?? []).map((person) => (
          <View key={person.id} style={layout.row}>
            <Avatar person={person} />
            <T>{person.name}</T>
          </View>
        ))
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
          onPress={() => go(`/members/${post.author.id}`)}
        >
          <Avatar person={post.author} />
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
        {mine && post.kind !== "streak" && (
          <IconButton
            icon={MoreHorizontal}
            label="Post options"
            onPress={() => setRemove(true)}
          />
        )}
      </View>
      <PostContent post={post} />
      {post.reviewStatus !== "APPROVED" && (
        <T
          size={12}
          color={post.reviewStatus === "CHALLENGED" ? c.danger : c.amber}
        >
          {post.reviewStatus === "CHALLENGED"
            ? "Challenged"
            : `${post.approvalCount} of ${post.requiredApprovals} approvals`}
        </T>
      )}
      <View
        style={[
          layout.wrap,
          { paddingTop: 14, borderTopWidth: 1, borderTopColor: c.edge },
        ]}
      >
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
            label={String(post.likeCount)}
            onPress={() => setLikes(true)}
          />
        )}
        {!detail && (
          <Button
            compact
            kind="plain"
            icon={post.canReview ? ShieldCheck : MessageCircle}
            label={post.canReview ? "Review" : `${post.commentCount} comments`}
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
          <T>Its attachments and discussion will also be removed.</T>
          <Notice message={a.error} />
          <Button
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
      <Heading
        title={memberId ? "Posts" : review ? "Review" : "Feed"}
        detail={
          review
            ? "Give your circle a thoughtful verdict."
            : memberId
              ? undefined
              : circle?.name
        }
        action={
          !review && !memberId ? (
            <Button
              icon={Plus}
              label="Check in"
              onPress={() => setMood(true)}
            />
          ) : undefined
        }
      />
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
            <Card>
              <T weight="600">
                {review ? "You're all caught up." : "Your circle starts here."}
              </T>
              <T color={c.muted}>
                {review
                  ? "New posts will appear when they need a verdict."
                  : "Share a check-in or finish a task to get things going."}
              </T>
            </Card>
          )}
          {(page.data?.nextCursor ?? (!cursor ? data.nextCursor : null)) && (
            <Button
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
        <T weight="600">{reply.author.name}</T>
        <T size={12} color={c.muted}>
          {relative(reply.createdAt)}
        </T>
      </View>
      {reply.verdict && (
        <T size={12} color={reply.verdict === "APPROVED" ? c.mint : c.danger}>
          {reply.verdict === "APPROVED" ? "Approved" : "Challenged"}
        </T>
      )}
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
      <View style={layout.wrap}>
        <Button
          compact
          kind={reply.likedByMe ? "primary" : "plain"}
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
      <Post post={post} detail />
      <Discussion type={targetOf(post.kind)} id={post.id} post={post} />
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
          <View style={layout.wrap}>
            {[
              ["COMMENT", "Comment"],
              ["APPROVED", "Approve"],
              ["CHALLENGED", "Challenge"],
            ].map(([value, label]) => (
              <Button
                key={value}
                compact
                label={label}
                selected={decision === value}
                kind={decision === value ? "primary" : "secondary"}
                onPress={() => setDecision(value)}
              />
            ))}
          </View>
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
        data.map((member) => (
          <Card key={member.id}>
            <Pressable
              accessibilityRole="button"
              onPress={() => go(`/members/${member.id}`)}
              style={layout.row}
            >
              <Avatar person={member} size={44} />
              <View style={layout.flex}>
                <T size={18} weight="600">
                  {member.name}
                </T>
                <T size={13} color={c.muted}>
                  {member.tasks.filter((t) => t.status === "VERIFIED").length}/
                  {member.tasks.length} tasks verified ·{" "}
                  {member.role === "OWNER" ? "Owner" : "Member"}
                </T>
              </View>
            </Pressable>
            {member.note && <T color={c.muted}>{member.note}</T>}
          </Card>
        ))
      )}
    </>
  );
}
