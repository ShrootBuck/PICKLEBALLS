import { LinearGradient } from "expo-linear-gradient";
import { useNetworkState } from "expo-network";
import { useNavigation } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { Bell, Check, ChevronDown, Settings, Users } from "lucide-react-native";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useLayoutEffect, useState } from "react";
import {
  Dimensions,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BannerSnapshot } from "../../../lib/banner-types";
import { useApp, useResource } from "../data/state";
import {
  Avatar,
  alpha,
  Button,
  Card,
  c,
  go,
  IconButton,
  layout,
  Notice,
  Row,
  radius,
  Sheet,
  T,
  useTheme,
} from "./kit";
import { createVideoViewport, VideoViewport } from "./video-viewport";

function Announcements() {
  const { boot } = useApp();
  const viewer = boot?.viewer?.id;
  const storageKey = `pb.banners.${viewer ?? "guest"}`;
  const { data } = useResource<BannerSnapshot>("/api/banners");
  const [dismissed, setDismissed] = useState<string[]>([]),
    [now, setNow] = useState(Date.now());
  useEffect(() => {
    let live = true;
    const read =
      Platform.OS === "web"
        ? Promise.resolve(localStorage.getItem(storageKey))
        : SecureStore.getItemAsync(storageKey);
    void read
      .then((value) => {
        if (live) setDismissed(value ? JSON.parse(value) : []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [storageKey]);
  const dismiss = (key: string) => {
    const next = [...dismissed, key];
    setDismissed(next);
    if (Platform.OS === "web")
      localStorage.setItem(storageKey, JSON.stringify(next));
    else void SecureStore.setItemAsync(storageKey, JSON.stringify(next));
  };
  const banners =
    data?.banners.filter(
      (banner) =>
        Date.parse(banner.startsAt) <= now &&
        Date.parse(banner.endsAt) > now &&
        !dismissed.includes(banner.id + banner.updatedAt),
    ) ?? [];
  // Only tick while something is scheduled to appear or expire.
  const scheduled = !!data?.banners.length;
  useEffect(() => {
    if (!scheduled) return;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [scheduled]);
  return (
    <>
      {banners.map((banner) => (
        <View
          key={banner.id}
          style={{
            paddingVertical: 14,
            paddingHorizontal: 18,
            gap: 6,
            borderRadius: radius.card,
            backgroundColor: alpha(banner.color, 0.18),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: alpha(banner.color, 0.4),
          }}
        >
          <T>{banner.message}</T>
          {banner.dismissible && (
            <Button
              kind="plain"
              compact
              label="Dismiss"
              onPress={() => dismiss(banner.id + banner.updatedAt)}
            />
          )}
        </View>
      ))}
    </>
  );
}

/** The circle switcher lives with the page it affects. The header scrolls
 * with the list, leaving the native navigation stack for detail pages. */
const rootTitles = {
  today: "Today",
  streaks: "Streaks",
  feed: "Feed",
  circle: "Circle",
  profile: "You",
};
type Root = keyof typeof rootTitles;

function RootBar({ root }: { root: Root }) {
  const { boot, circle, select } = useApp();
  const { accent } = useTheme();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const { data } = useResource<{ unreadCount: number }>("/api/notifications");
  const unread = data?.unreadCount ?? 0;
  const viewer = boot?.viewer;
  const change = async (id: string) => {
    if (switching) return;
    setSwitching(true);
    setError("");
    try {
      if (id !== circle?.id) await select(id);
      setOpen(false);
    } catch {
      setError("Couldn't switch circles. Try again.");
    } finally {
      setSwitching(false);
    }
  };
  return (
    <View style={[layout.row, { gap: 10, paddingHorizontal: 2 }]}>
      <View style={layout.flex}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${circle?.name}, switch circle`}
          hitSlop={{ top: 10, bottom: 10 }}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [
            layout.row,
            { gap: 4, alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <T
            size={14}
            weight="600"
            color={accent}
            lines={1}
            style={{ flexShrink: 1 }}
          >
            {circle?.name}
          </T>
          <ChevronDown size={15} color={accent} strokeWidth={2.4} />
        </Pressable>
        <T size={34} weight="700" style={{ letterSpacing: -1 }}>
          {rootTitles[root]}
        </T>
      </View>
      <View style={{ borderRadius: 22, backgroundColor: c.card }}>
        <IconButton
          icon={Bell}
          label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          onPress={() => go("/notifications")}
        />
        {unread > 0 && (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              right: 10,
              top: 9,
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: accent,
              borderWidth: 2,
              borderColor: c.card,
            }}
          />
        )}
      </View>
      {root === "profile" ? (
        <View style={{ borderRadius: 22, backgroundColor: c.card }}>
          <IconButton
            icon={Settings}
            label="Settings"
            onPress={() => go("/settings")}
          />
        </View>
      ) : (
        viewer && (
          <Pressable
            accessibilityLabel="Your profile"
            accessibilityRole="button"
            onPress={() => go("/profile")}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
          >
            <Avatar person={viewer} size={44} />
          </Pressable>
        )
      )}
      {open && (
        <Sheet title="Your circles" close={() => setOpen(false)}>
          <Card list>
            {boot?.circles.map((item) => (
              <Row
                key={item.id}
                title={item.name}
                detail={item.role === "OWNER" ? "Owner" : "Member"}
                icon={Users}
                chevron={false}
                right={
                  circle?.id === item.id ? (
                    <Check size={20} color={accent} />
                  ) : undefined
                }
                onPress={() => void change(item.id)}
              />
            ))}
          </Card>
          <Notice message={error} />
          {!boot?.demo && (
            <Button
              full
              label="Create or join a circle"
              disabled={switching}
              onPress={() => {
                setOpen(false);
                go("/circles");
              }}
            />
          )}
        </Sheet>
      )}
    </View>
  );
}

/** Faint accent light behind the content, so the bars have something to bend. */
export function Backdrop({ scrolling = false }: { scrolling?: boolean }) {
  const { accent } = useTheme();
  // Inside a scroll view the light starts above the content, under the bar,
  // and scrolls away with it.
  const top = scrolling ? -420 : 0;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top,
        // Reach past the page padding to the screen edges.
        left: scrolling ? -16 : 0,
        right: scrolling ? -16 : 0,
        height: 1100,
      }}
    >
      <LinearGradient
        colors={[alpha(accent, 0.055), alpha(accent, 0.012), "transparent"]}
        locations={[0, 0.5, 1]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 1000,
        }}
      />
    </View>
  );
}

/** Turns a page into a virtualized list, for long feeds. */
export type ScreenList<T> = {
  data: T[];
  key: (item: T) => string;
  render: (item: T) => ReactElement;
  /** Called near the end of the list to load the next page. */
  more?: () => void;
  /** Shown under the last item, for paging state. */
  footer?: ReactNode;
  /** Shown instead of the items when there are none. */
  empty?: ReactElement;
};

/** Keep the same scroll container as data arrives or a filter changes. */
export function Screen<T>({
  children,
  title,
  root,
  list,
}: {
  children?: ReactNode;
  title?: string;
  /** First screen of a tab. */
  root?: Root;
  list?: ScreenList<T>;
}) {
  const navigation = useNavigation();
  const { accent } = useTheme();
  const { circle, reload, error, cache } = useApp();
  const network = useNetworkState();
  const { width } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const limit = root === "today" || root === "streaks" ? 1060 : 700;
  const pad = {
    paddingHorizontal: Math.max(18, (width - limit) / 2),
    paddingTop: root ? 12 : 10,
    paddingBottom: Platform.OS === "web" ? 112 : 40,
  };
  const [refreshing, setRefreshing] = useState(false);
  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: !root,
      ...(title ? { title } : null),
    });
  }, [navigation, root, title]);
  const refreshControl = (
    <RefreshControl
      tintColor={accent}
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        try {
          await Promise.all([cache.invalidate(), reload()]);
        } finally {
          setRefreshing(false);
        }
      }}
    />
  );
  const header = (
    <>
      {root && circle && <RootBar root={root} />}
      {root && <Announcements />}
      <Notice
        message={
          network.isConnected === false
            ? "You're offline. Reconnect to load updates and save changes."
            : error
        }
      />
      {children}
    </>
  );

  const [viewport] = useState(() =>
    createVideoViewport(() => Dimensions.get("window").height),
  );
  const common = {
    ...(Platform.OS === "ios" && {
      onScroll: viewport.update,
      onContentSizeChange: viewport.update,
      onLayout: viewport.update,
      scrollEventThrottle: 100,
    }),
    style: { flex: 1 },
    contentInsetAdjustmentBehavior: "automatic" as const,
    // Root editors live in sheets. Only their own scroll view should move
    // when the keyboard opens, or the tab can jump under the status bar.
    automaticallyAdjustKeyboardInsets: !root,
    keyboardShouldPersistTaps: "handled" as const,
    keyboardDismissMode: "on-drag" as const,
    refreshControl,
  };
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.bg,
        paddingLeft: safe.left,
        paddingRight: safe.right,
      }}
    >
      <Backdrop />
      <VideoViewport.Provider value={viewport}>
        {list ? (
          <FlatList
            {...common}
            maintainVisibleContentPosition={
              Platform.OS === "ios"
                ? {
                    minIndexForVisible: 1,
                    autoscrollToTopThreshold: 60,
                  }
                : undefined
            }
            data={list.data}
            keyExtractor={list.key}
            renderItem={({ item }) => list.render(item)}
            ListHeaderComponent={
              <View style={{ gap: 19, marginBottom: 16 }}>{header}</View>
            }
            ItemSeparatorComponent={Gap}
            ListEmptyComponent={list.empty}
            ListFooterComponent={
              list.footer ? (
                <View style={{ marginTop: 16 }}>{list.footer}</View>
              ) : undefined
            }
            onEndReached={list.more}
            onEndReachedThreshold={1}
            initialNumToRender={4}
            maxToRenderPerBatch={4}
            windowSize={7}
            removeClippedSubviews={Platform.OS === "android"}
            contentContainerStyle={pad}
          />
        ) : (
          <ScrollView {...common} contentContainerStyle={{ ...pad, gap: 19 }}>
            {header}
          </ScrollView>
        )}
      </VideoViewport.Provider>
    </View>
  );
}
function Gap() {
  return <View style={{ height: 14 }} />;
}
