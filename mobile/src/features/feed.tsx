import { useIsFocused } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  Heart,
  ImageOff,
  MessageCircle,
  MoreHorizontal,
  ShieldCheck,
  Timer,
} from "lucide-react-native";
import { useContext, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  DeviceEventEmitter,
  Image,
  Platform,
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
import { canEditReply, replyEditWindowMs } from "../../../lib/task-policy";
import {
  formatTimelapseDuration,
  type TimelapseSession,
} from "../../../lib/timelapse-policy";
import { apiOrigin, credentials, knownCredentials } from "../data/api";
import { feedPosts } from "../data/feed";
import {
  invalidatePath,
  patchCache,
  useAction,
  useApp,
  useResource,
  useResources,
} from "../data/state";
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
import type { ScreenList } from "../ui/shell";
import { VideoViewport } from "../ui/video-viewport";
import { MoodSummary } from "./composers";
import { MediaPicker } from "./tasks";

export { Avatar };

function Video({
  uri,
  headers,
  active,
  mediaId,
}: {
  active: boolean;
  uri: string;
  headers: Record<string, string>;
  /** Looks up whether this video was recorded in the app as a timelapse. */
  mediaId?: string;
}) {
  const viewport = useContext(VideoViewport);
  const autoplay = Platform.OS === "ios" && !!mediaId && !!viewport;
  const player = useVideoPlayer({ uri, headers }, (video) => {
    if (autoplay) {
      video.loop = true;
      video.muted = true;
    }
  });
  const frame = useRef<React.ComponentRef<typeof View>>(null);
  const focused = useIsFocused();
  const [fullscreen, setFullscreen] = useState(false);
  const [pip, setPip] = useState(false);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [selected, setSelected] = useState(false);
  useEffect(() => {
    if (!autoplay) return;
    const subscription = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => subscription.remove();
  }, [autoplay]);
  useEffect(() => {
    if (!autoplay || !active || !focused || !frame.current) {
      setSelected(false);
      return;
    }
    return viewport?.observe(frame.current, setSelected);
  }, [active, autoplay, focused, viewport]);
  const eligible = active && focused && foreground && selected;
  const previous = useRef<typeof player | null>(null);
  useEffect(() => {
    if (!autoplay) {
      if (!active) player.pause();
      return;
    }
    if (pip || fullscreen) return;
    if (!eligible) player.pause();
    else if (previous.current !== player) {
      player.muted = true;
      player.play();
    }
    previous.current = eligible ? player : null;
  }, [active, autoplay, eligible, fullscreen, pip, player]);
  const { data } = useResource<{ timelapse?: TimelapseSession | null }>(
    mediaId ? `/api/media/${encodeURIComponent(mediaId)}?playback=1` : null,
  );
  const timelapse = data?.timelapse;
  return (
    <View
      ref={frame}
      collapsable={false}
      onLayout={viewport?.update}
      style={{ flex: 1 }}
    >
      <VideoView
        onPictureInPictureStart={() => setPip(true)}
        onPictureInPictureStop={() => setPip(false)}
        player={player}
        nativeControls
        style={{ flex: 1 }}
        contentFit={fullscreen ? "contain" : "cover"}
        onFullscreenEnter={() => setFullscreen(true)}
        onFullscreenExit={() => setFullscreen(false)}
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
            paddingVertical: 6,
            paddingHorizontal: 10,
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
  active,
  legacyProof = false,
}: {
  id: string;
  reportId?: string;
  active: boolean;
  legacyProof?: boolean;
}) {
  const { circle } = useApp();
  const [headers, setHeaders] = useState(() => knownCredentials(circle?.id)),
    [failed, setFailed] = useState(false),
    [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let live = true;
    void credentials(circle?.id).then((value) => {
      if (live)
        setHeaders((prior) =>
          prior?.Cookie === value.Cookie &&
          prior?.["x-pb-circle"] === value["x-pb-circle"]
            ? prior
            : value,
        );
    });
    return () => {
      live = false;
    };
  }, [circle?.id]);
  const uri = legacyProof
    ? `${apiOrigin}/api/proofs/${encodeURIComponent(id)}/image`
    : reportId
      ? `${apiOrigin}/api/moderation/media/${reportId}/${id}`
      : `${apiOrigin}/api/media/${encodeURIComponent(id)}`;
  if (!headers) return <ActivityIndicator />;
  if (failed)
    return (
      <Row
        title="Media couldn't load"
        detail="Tap to try again."
        icon={ImageOff}
        color={c.muted}
        onPress={() => setFailed(false)}
      />
    );
  return !legacyProof && id.startsWith("v_") ? (
    <Video
      active={active}
      uri={uri}
      headers={headers}
      mediaId={reportId ? undefined : id}
    />
  ) : (
    <>
      <Pressable
        accessibilityRole="button"
        style={{ flex: 1 }}
        accessibilityLabel="Expand photo"
        onPress={() => setExpanded(true)}
      >
        <Image
          accessibilityLabel="Post attachment"
          source={{ uri, headers }}
          resizeMode="cover"
          onError={() => setFailed(true)}
          style={{ flex: 1 }}
        />
        <View
          style={{
            position: "absolute",
            bottom: 8,
            right: 8,
            padding: 7,
            backgroundColor: "#111113aa",
            borderRadius: 999,
          }}
        >
          <Expand size={14} color={c.text} />
        </View>
      </Pressable>
      {expanded && (
        <Sheet title="Photo" close={() => setExpanded(false)}>
          <ScrollView
            minimumZoomScale={1}
            maximumZoomScale={4}
            style={{ height: 560 }}
            centerContent
          >
            <Image
              accessibilityLabel="Full photo"
              source={{ uri, headers }}
              resizeMode="contain"
              style={{ width: "100%", height: 560 }}
            />
          </ScrollView>
        </Sheet>
      )}
    </>
  );
}
type MediaProps = { ids: string[]; reportId?: string; legacyProof?: boolean };

export function Attachments(props: MediaProps) {
  if (!props.ids.length) return null;
  return <MediaPager key={JSON.stringify(props.ids)} {...props} />;
}

function MediaPager({ ids, reportId, legacyProof }: MediaProps) {
  const pager = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const multiple = ids.length > 1;
  const slide = (id: string, i: number) => (
    <View key={id} style={{ width, height: "100%", justifyContent: "center" }}>
      <Attachment
        id={id}
        reportId={reportId}
        legacyProof={legacyProof}
        active={i === index}
      />
    </View>
  );
  const arrow = (delta: number) => {
    const destination = index + delta;
    if (destination < 0 || destination >= ids.length) return null;
    const Icon = delta < 0 ? ChevronLeft : ChevronRight;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          delta < 0 ? "Previous attachment" : "Next attachment"
        }
        onPress={() =>
          pager.current?.scrollTo({ x: destination * width, animated: true })
        }
        style={{
          position: "absolute",
          top: "50%",
          marginTop: -22,
          [delta < 0 ? "left" : "right"]: 2,
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            backgroundColor: "#111113aa",
            borderRadius: 999,
            padding: 5,
          }}
        >
          <Icon size={22} color="white" />
        </View>
      </Pressable>
    );
  };
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{
        width: "100%",
        aspectRatio: 3 / 4,
        maxHeight: 600,
        overflow: "hidden",
        borderRadius: radius.control,
        backgroundColor: "rgba(255,255,255,0.05)",
      }}
    >
      {width > 0 &&
        (multiple ? (
          <>
            <ScrollView
              ref={pager}
              horizontal
              pagingEnabled
              directionalLockEnabled
              showsHorizontalScrollIndicator={false}
              onLayout={() =>
                pager.current?.scrollTo({ x: index * width, animated: false })
              }
              onMomentumScrollEnd={({ nativeEvent }) =>
                setIndex(
                  Math.max(
                    0,
                    Math.min(
                      ids.length - 1,
                      Math.round(nativeEvent.contentOffset.x / width),
                    ),
                  ),
                )
              }
            >
              {ids.map(slide)}
            </ScrollView>
            {arrow(-1)}
            {arrow(1)}
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 10,
                right: 10,
                borderRadius: 999,
                backgroundColor: "#111113aa",
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <T size={12} weight="600" color="white">
                {index + 1} / {ids.length}
              </T>
            </View>
          </>
        ) : (
          slide(ids[0], 0)
        ))}
    </View>
  );
}
export function relative(date: string) {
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
// `onOpen` makes the words open the conversation. Media keeps its own
// controls, so it stays outside that button.
function PostContent({
  post,
  onOpen,
}: {
  post: FeedPost;
  onOpen?: () => void;
}) {
  const accent = useAccent();
  const words = (
    <>
      {post.kind === "proof" && (
        <T size={17} weight="600">
          {post.title}
        </T>
      )}
      {post.kind === "streak" && (
        <T size={17} weight="600">
          {post.streakTitle} · {post.count} {post.count === 1 ? "day" : "days"}
        </T>
      )}
      {post.kind === "screen-time" && (
        <View style={{ gap: 2 }}>
          <T size={17} weight="600">
            {Math.floor(post.dailyAverageMinutes / 60)}h{" "}
            {post.dailyAverageMinutes % 60}m daily average
          </T>
          <T size={13} color={c.muted}>
            {weekRange(post.weekStart)}
          </T>
        </View>
      )}
      {post.kind === "check-in" &&
        post.valence != null &&
        (MoodSummary ? (
          <>
            <MoodSummary
              value={post.valence}
              feelings={post.feelings}
              impacts={post.impacts}
            />
            {!!post.prompt && (
              <T color={c.muted} weight="600">
                {post.prompt}
              </T>
            )}
          </>
        ) : (
          <T color={accent} weight="500">
            {post.valence < -30
              ? "Feeling low"
              : post.valence > 30
                ? "Feeling good"
                : "Checking in"}
            {post.feelings?.length ? ` · ${post.feelings.join(", ")}` : ""}
          </T>
        ))}
      {!!post.body && <T size={16}>{post.body}</T>}
    </>
  );
  const hasWords =
    post.kind !== "check-in" || post.valence != null || Boolean(post.body);
  return (
    <View style={{ gap: 10 }}>
      {hasWords &&
        (onOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens the conversation"
            onPress={onOpen}
            style={({ pressed }) => ({ gap: 10, opacity: pressed ? 0.65 : 1 })}
          >
            {words}
          </Pressable>
        ) : (
          words
        ))}
      {post.kind === "proof" && !post.mediaIds.length ? (
        <Attachments ids={[post.id]} legacyProof />
      ) : post.kind === "proof" || post.kind === "check-in" ? (
        <Attachments ids={post.mediaIds} />
      ) : post.kind === "screen-time" ? (
        <Attachments ids={post.mediaIds} />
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
        <Card list>
          {data.people.map((person) => (
            <Row
              key={person.id}
              left={<Avatar person={person} size={32} />}
              title={person.name}
              onPress={() => {
                close();
                go(`/members/${person.id}`);
              }}
            />
          ))}
        </Card>
      )}
      <View style={layout.wrap}>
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
      </View>
    </Sheet>
  );
}
/** A quiet icon-and-count control for the post footer. */
function Action({
  icon: Icon,
  label,
  count,
  on = false,
  onPress,
  onCount,
}: {
  icon: typeof Heart;
  label: string;
  count?: number;
  on?: boolean;
  onPress: () => void;
  onCount?: () => void;
}) {
  const accent = useAccent();
  const color = on ? accent : c.muted;
  return (
    <View style={[layout.row, { gap: 0 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: on }}
        onPress={onPress}
        hitSlop={8}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          minHeight: 36,
          paddingHorizontal: 8,
          opacity: pressed ? 0.5 : 1,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        })}
      >
        <Icon size={19} color={color} fill={on ? accent : "transparent"} />
        {count != null && count > 0 && !onCount && (
          <T size={14} weight="500" color={color}>
            {count}
          </T>
        )}
      </Pressable>
      {count != null && count > 0 && onCount && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${count} ${count === 1 ? "like" : "likes"}, see who`}
          onPress={onCount}
          hitSlop={8}
          style={({ pressed }) => ({
            minHeight: 36,
            justifyContent: "center",
            paddingRight: 8,
            marginLeft: -4,
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <T size={14} weight="500" color={color}>
            {count}
          </T>
        </Pressable>
      )}
    </View>
  );
}
const kindLabel = (kind: FeedPost["kind"]) =>
  kind === "check-in"
    ? "Check-in"
    : kind === "proof"
      ? "Task proof"
      : kind === "streak"
        ? "Streak"
        : "Screen time";
/** Updates one post everywhere it is cached: feed pages and its own page. */
function patchPost(post: FeedPost, update: (post: FeedPost) => FeedPost) {
  const same = (item: FeedPost) =>
    item.kind === post.kind && item.id === post.id;
  patchCache(
    (path) =>
      path.startsWith("/api/feed") || path.startsWith("/api/mobile/post"),
    (data) => {
      const page = data as Partial<FeedPage> & Partial<FeedPost>;
      if (Array.isArray(page.items)) {
        if (!page.items.some(same)) return data;
        return {
          ...page,
          items: page.items.map((item) => (same(item) ? update(item) : item)),
        };
      }
      return same(data as FeedPost) ? update(data as FeedPost) : data;
    },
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
  const like = () => {
    if (a.busy) return;
    const liked = !post.likedByMe;
    const apply = (value: boolean) =>
      patchPost(post, (item) => ({
        ...item,
        likedByMe: value,
        likeCount: Math.max(0, item.likeCount + (value ? 1 : -1)),
      }));
    apply(liked);
    void a.run(
      async () => {
        await a.mutate("/api/likes", "PUT", {
          targetType: "POST",
          targetId: post.id,
          liked,
        });
      },
      () => apply(!liked),
    );
  };
  const open = () => go(`/posts/${post.kind}/${post.id}`);
  const status =
    post.reviewStatus === "APPROVED" || !post.reviewStatus
      ? null
      : post.reviewStatus === "CHALLENGED"
        ? { label: "Challenged", color: c.danger }
        : {
            label: `${post.approvalCount}/${post.requiredApprovals} approvals`,
            color: c.amber,
          };
  // Controls sit beside the parts that open the conversation, never inside
  // them, so each stays reachable on its own.
  const meta = (
    <>
      <T size={16} weight="600" lines={1}>
        {post.author.name}
      </T>
      <T size={13} color={c.muted}>
        {kindLabel(post.kind)} · {relative(post.createdAt)}
      </T>
    </>
  );
  const header = (
    <View style={[layout.row, { gap: 12 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${post.author.name}'s profile`}
        onPress={() => go(mine ? "/profile" : `/members/${post.author.id}`)}
        hitSlop={4}
        style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
      >
        <Avatar person={post.author} size={40} />
      </Pressable>
      {detail ? (
        <View style={layout.flex}>{meta}</View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens the conversation"
          onPress={open}
          style={({ pressed }) => [
            layout.flex,
            { opacity: pressed ? 0.65 : 1 },
          ]}
        >
          {meta}
        </Pressable>
      )}
      {(!mine || post.kind !== "streak") && (
        <View style={{ marginRight: -10 }}>
          <IconButton
            icon={MoreHorizontal}
            color={c.muted}
            label={mine ? "Post options" : "Report or block"}
            onPress={() =>
              mine ? setRemove(true) : go(safetyHref("post", post.id))
            }
          />
        </View>
      )}
    </View>
  );
  return (
    <Card>
      {header}
      <PostContent post={post} onOpen={detail ? undefined : open} />
      <View
        style={[
          layout.wrap,
          { gap: 4, marginLeft: -8, marginTop: -4, marginBottom: -6 },
        ]}
      >
        <Action
          icon={Heart}
          label={post.likedByMe ? "Unlike" : "Like"}
          on={post.likedByMe}
          count={post.likeCount}
          onPress={like}
          onCount={() => setLikes(true)}
        />
        {!detail && (
          <Action
            icon={MessageCircle}
            label={
              post.commentCount
                ? `${post.commentCount} ${post.commentCount === 1 ? "comment" : "comments"}`
                : "Comment"
            }
            count={post.commentCount}
            onPress={open}
          />
        )}
        {(status || (!detail && post.canReview)) && (
          <View
            style={[
              layout.wrap,
              { marginLeft: "auto", justifyContent: "flex-end" },
            ]}
          >
            {status && (
              <T
                size={13}
                weight="500"
                color={status.color}
                style={{ flexShrink: 1 }}
              >
                {status.label}
              </T>
            )}
            {!detail && post.canReview && (
              <Button
                compact
                kind="primary"
                icon={ShieldCheck}
                label="Review"
                onPress={open}
              />
            )}
          </View>
        )}
      </View>
      <Notice message={a.error} />
      {likes && (
        <Likes type="POST" id={post.id} close={() => setLikes(false)} />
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
                await a.mutate(`/api/content/post/${post.id}`, "DELETE", {
                  circleId: circle?.id,
                });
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
/**
 * The feed's pages, loaded as the reader nears the end. Every loaded page
 * stays cached, so going back to the feed lands where it was.
 */
export function useFeed(query: string | null) {
  const { circle } = useApp();
  const key = JSON.stringify([circle?.id, query]);
  const [pagination, setPagination] = useState<{
    key: string;
    cursors: string[];
  }>({ key, cursors: [] });
  const cursors = pagination.key === key ? pagination.cursors : [];
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      "moderation-changed",
      () => setPagination({ key, cursors: [] }),
    );
    return () => subscription.remove();
  }, [key]);
  const paths =
    query === null
      ? [null]
      : [
          `/api/feed?${query}`,
          ...cursors.map(
            (cursor) =>
              `/api/feed?${query}&cursor=${encodeURIComponent(cursor)}`,
          ),
        ];
  const pages = useResources<FeedPage>(paths);
  const posts = feedPosts(pages.map((page) => page.data));
  const last = pages[pages.length - 1];
  const next = last.data?.nextCursor ?? null;
  return {
    posts,
    ready: !!pages[0].data,
    error: pages[0].error,
    pageError: cursors.length ? last.error : undefined,
    loadingMore: cursors.length > 0 && !last.data && !last.error,
    hasMore: !!next,
    retry: () => {
      const path = paths.at(-1);
      if (path) invalidatePath(path);
    },
    more: () => {
      if (!next || !last.data || cursors.includes(next)) return;
      setPagination({ key, cursors: [...cursors, next] });
    },
  };
}
/** The list half of a feed page, for `Screen`. */
export function feedList(
  feed: ReturnType<typeof useFeed>,
  empty: { review?: boolean; mine?: boolean; hidden?: boolean } = {},
): ScreenList<FeedPost> {
  const key = (post: FeedPost) => `${post.kind}:${post.id}`;
  const render = (post: FeedPost) => <Post post={post} />;
  if (empty.hidden) return { data: [], key, render };
  return {
    data: feed.posts,
    key,
    render,
    more: feed.more,
    empty: !feed.ready ? (
      <Loading error={feed.error} />
    ) : empty.review ? (
      <Empty
        icon={ShieldCheck}
        title="You're all caught up"
        detail="New posts will appear here when they need a verdict."
      />
    ) : (
      <Empty
        icon={MessageCircle}
        title={empty.mine ? "Nothing posted yet" : "Your circle starts here"}
        detail={
          empty.mine
            ? "Proofs, check-ins and milestones will show up here."
            : "Share a check-in or finish a task to get things going."
        }
      />
    ),
    footer: feed.loadingMore ? (
      <ActivityIndicator color={c.muted} style={{ padding: 16 }} />
    ) : feed.pageError ? (
      <View style={{ gap: 10 }}>
        <Notice message={feed.pageError} />
        <Button label="Try again" onPress={feed.retry} />
      </View>
    ) : !empty.review &&
      !empty.mine &&
      feed.ready &&
      feed.posts.length > 0 &&
      !feed.hasMore ? (
      <T size={13} color={c.quiet} style={{ textAlign: "center", padding: 8 }}>
        You're all caught up.
      </T>
    ) : undefined,
  };
}
type Reply = {
  id: string;
  body: string;
  author: SocialAuthor;
  createdAt: string;
  updatedAt?: string;
  mediaIds: string[];
  likedByMe: boolean;
  likeCount: number;
  reviewDecision?: "APPROVED" | "CHALLENGED" | null;
};
function ReplyRow({ reply }: { reply: Reply }) {
  const { boot, circle } = useApp();
  const a = useAction();
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [body, setBody] = useState(reply.body);
  const mine = reply.author.id === boot?.viewer?.id;
  const editable = mine && !reply.reviewDecision;
  const [expired, setExpired] = useState(
    () => !canEditReply(new Date(reply.createdAt)),
  );
  useEffect(() => {
    if (!editable || expired) return;
    const remaining =
      Date.parse(reply.createdAt) + replyEditWindowMs - Date.now();
    const timer = setTimeout(
      () => setExpired(true),
      Math.max(0, remaining + 1),
    );
    return () => clearTimeout(timer);
  }, [editable, expired, reply.createdAt]);
  const like = () => {
    if (a.busy) return;
    const liked = !reply.likedByMe;
    const apply = (value: boolean) =>
      patchCache(
        (path) => path.startsWith("/api/replies"),
        (data) => {
          const page = data as { replies?: Reply[] };
          const swap = (rows?: Reply[]) =>
            rows?.map((row) =>
              row.id === reply.id
                ? {
                    ...row,
                    likedByMe: value,
                    likeCount: Math.max(0, row.likeCount + (value ? 1 : -1)),
                  }
                : row,
            );
          return page.replies?.some((row) => row.id === reply.id)
            ? { ...page, replies: swap(page.replies) }
            : data;
        },
      );
    apply(liked);
    void a.run(
      async () => {
        await a.mutate("/api/likes", "PUT", {
          targetType: "REPLY",
          targetId: reply.id,
          liked,
        });
      },
      () => apply(!liked),
    );
  };
  return (
    <View style={{ paddingVertical: 14, gap: 8 }}>
      <View style={[layout.row, { gap: 10 }]}>
        <Avatar person={reply.author} size={36} />
        <View style={layout.flex}>
          <T size={15} weight="600" lines={1}>
            {reply.author.name}
          </T>
          <T size={13} color={c.muted}>
            {relative(reply.createdAt)}
            {reply.updatedAt && reply.updatedAt !== reply.createdAt
              ? " · Edited"
              : ""}
          </T>
        </View>
        {reply.reviewDecision && (
          <Badge
            tone={reply.reviewDecision === "APPROVED" ? "success" : "danger"}
            label={
              reply.reviewDecision === "APPROVED" ? "Approved" : "Challenged"
            }
          />
        )}
      </View>
      {mode === "edit" ? (
        <Field
          autoFocus
          label="Comment"
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={500}
        />
      ) : (
        !!reply.body && <T size={15}>{reply.body}</T>
      )}
      <Attachments ids={reply.mediaIds} />
      {mode === "edit" && expired && (
        <T size={13} color={c.muted}>
          The 10-minute edit window has closed.
        </T>
      )}
      <View style={[layout.wrap, { gap: 4, marginLeft: -8, marginBottom: -6 }]}>
        {mode ? (
          <>
            <Button
              compact
              kind="plain"
              label="Cancel"
              disabled={a.busy}
              onPress={() => setMode(null)}
            />
            <Button
              compact
              kind={mode === "delete" ? "danger" : "primary"}
              label={mode === "delete" ? "Confirm delete" : "Save"}
              disabled={
                a.busy || (mode === "edit" && (expired || !body.trim()))
              }
              onPress={() =>
                a.run(async () => {
                  if (mode === "edit") {
                    await a.mutate(`/api/replies/${reply.id}`, "PATCH", {
                      body,
                    });
                  } else {
                    await a.mutate(`/api/content/reply/${reply.id}`, "DELETE", {
                      circleId: circle?.id,
                    });
                  }
                  setMode(null);
                })
              }
            />
          </>
        ) : (
          <>
            <Action
              icon={Heart}
              label={reply.likedByMe ? "Unlike" : "Like"}
              on={reply.likedByMe}
              count={reply.likeCount}
              onPress={like}
            />
            {!mine && reply.author.id !== "deleted" && (
              <Button
                kind="plain"
                compact
                label="Report"
                onPress={() => go(safetyHref("reply", reply.id))}
              />
            )}
            {editable && !expired && (
              <Button
                compact
                kind="plain"
                label="Edit"
                disabled={a.busy}
                onPress={() => {
                  setBody(reply.body);
                  setMode("edit");
                }}
              />
            )}
            {editable && (
              <Button
                compact
                kind="plain"
                label="Delete"
                disabled={a.busy}
                onPress={() => setMode("delete")}
              />
            )}
          </>
        )}
      </View>
      <Notice message={a.error} />
    </View>
  );
}
export function PostDetail({ kind, id }: { kind: string; id: string }) {
  const { data: post, error } = useResource<FeedPost>(
    `/api/mobile/post?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`,
  );
  return post ? (
    <>
      {post.kind === "proof" && post.replacementId && (
        <Row
          title="This proof was replaced"
          detail="See the newer attempt."
          icon={ShieldCheck}
          onPress={() => go(`/posts/proof/${post.replacementId}`)}
        />
      )}
      <Post post={post} detail />
      {post.kind === "proof" && post.previousAttemptId && (
        <Button
          kind="plain"
          label="View earlier attempt"
          onPress={() => go(`/posts/proof/${post.previousAttemptId}`)}
        />
      )}
      <Discussion type="POST" id={post.id} post={post} />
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
  const [befores, setBefores] = useState<string[]>([]);
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      "moderation-changed",
      () => setBefores([]),
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    void base;
    setBefores([]);
  }, [base]);
  const [first, ...pages] = useResources<{
    replies: Reply[];
    hasMore: boolean;
  }>([base, ...befores.map((before) => `${base}&before=${before}`)]);
  const data = first.data;
  // The API returns newest first, both within and across pages.
  const replies = [
    ...new Map(
      [first, ...pages]
        .flatMap((page) => page.data?.replies ?? [])
        .map((row) => [row.id, row]),
    ).values(),
  ].reverse();
  const last = pages.at(-1) ?? first;
  const older = befores.at(-1);
  return (
    <>
      {post?.canReview && <Verdict post={post} id={id} />}
      <Section title="Conversation">
        {!data ? (
          <Loading error={first.error} />
        ) : (
          <>
            {last.data?.hasMore && (
              <Button
                kind="plain"
                label="Show older comments"
                onPress={() => {
                  const oldest = replies[0]?.id;
                  if (oldest && !befores.includes(oldest))
                    setBefores([...befores, oldest]);
                }}
              />
            )}
            {older &&
              !last.data &&
              (last.error ? (
                <View style={{ gap: 8 }}>
                  <Notice message={last.error} />
                  <Button
                    label="Retry older comments"
                    onPress={() => invalidatePath(`${base}&before=${older}`)}
                  />
                </View>
              ) : (
                <ActivityIndicator
                  accessibilityLabel="Loading older comments"
                  color={c.muted}
                />
              ))}
            {replies.length ? (
              <Card list>
                {replies.map((reply) => (
                  <ReplyRow key={reply.id} reply={reply} />
                ))}
              </Card>
            ) : (
              <T color={c.muted} style={{ paddingHorizontal: 4 }}>
                No comments yet. Start the conversation.
              </T>
            )}
          </>
        )}
        <Composer type={type} id={id} />
      </Section>
    </>
  );
}
function Composer({ type, id }: { type: string; id: string }) {
  const a = useAction();
  const [uploading, setUploading] = useState(false);
  const [body, setBody] = useState(""),
    [ids, setIds] = useState<string[]>([]);
  return (
    <Card>
      <Field
        label="Add a comment"
        multiline
        maxLength={500}
        placeholder="Say something kind, or useful…"
        value={body}
        onChangeText={setBody}
        style={{ minHeight: 72 }}
      />
      <MediaPicker
        value={ids}
        onChange={setIds}
        onBusyChange={setUploading}
        disabled={a.busy}
        compact
      />
      <Notice message={a.error} />
      <Button
        kind="primary"
        full
        label={a.busy ? "Sending…" : "Post comment"}
        disabled={a.busy || uploading || (!body.trim() && !ids.length)}
        onPress={() =>
          a.run(async () => {
            await a.mutate("/api/replies", "POST", {
              targetType: type,
              targetId: id,
              body,
              mediaIds: ids,
            });
            setBody("");
            setIds([]);
          })
        }
      />
    </Card>
  );
}
/** A reviewer's approve-or-challenge decision, above the conversation. */
function Verdict({ post, id }: { post: FeedPost; id: string }) {
  const a = useAction();
  const [uploading, setUploading] = useState(false);
  const [body, setBody] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [decision, setDecision] = useState<"APPROVED" | "CHALLENGED">("APPROVED");
  return (
    <Card
      prominent
      title="Your verdict"
      detail="Approve it, or challenge it and explain why."
    >
      <Segmented
        value={decision}
        onChange={setDecision}
        options={[
          { value: "APPROVED", label: "Approve" },
          { value: "CHALLENGED", label: "Challenge" },
        ]}
      />
      <Field
        label={
          decision === "APPROVED" ? "Why it checks out" : "What's missing?"
        }
        multiline
        maxLength={500}
        placeholder={
          decision === "APPROVED"
            ? "Looks complete, nice work…"
            : "Explain your challenge…"
        }
        value={body}
        onChangeText={setBody}
        style={{ minHeight: 72 }}
      />
      <MediaPicker
        value={ids}
        onChange={setIds}
        onBusyChange={setUploading}
        disabled={a.busy}
        compact
      />
      <Notice message={a.error} />
      <Button
        full
        kind={decision === "APPROVED" ? "primary" : "danger"}
        label={
          a.busy
            ? "Sending…"
            : decision === "APPROVED"
              ? "Approve post"
              : "Challenge post"
        }
        disabled={a.busy || uploading || !body.trim()}
        onPress={() =>
          a.run(async () => {
            const note = body;
            await a.mutate("/api/post-reviews/media", "POST", {
              id,
              revision: post.approvalRevision,
              note,
              decision,
              mediaIds: ids,
            });
            setBody("");
            setIds([]);
          })
        }
      />
    </Card>
  );
}
export function Members({ embedded = false }: { embedded?: boolean }) {
  const { data, error } = useResource<SocialMember[]>("/api/mobile/members");
  return (
    <>
      {!embedded && (
        <Heading
          title="Your circle"
          detail="The people keeping you accountable."
        />
      )}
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
                member.role === "OWNER" ? "Owner" : null,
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
