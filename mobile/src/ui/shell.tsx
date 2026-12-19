import { LinearGradient } from "expo-linear-gradient";
import { useNetworkState } from "expo-network";
import { Stack, useNavigation } from "expo-router";
import * as SecureStore from "expo-secure-store";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useLayoutEffect, useState } from "react";
import {
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import type { BannerSnapshot } from "../../../lib/banner-types";
import { refetchVisible, useApp, useResource } from "../data/state";
import { ScreenTimeForm } from "../features/more";
import { StreakForm } from "../features/streaks";
import { MoodForm, TaskForm } from "../features/tasks";
import { alpha, Button, c, go, Notice, radius, T, useTheme } from "./kit";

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

/** Native bar items for a tab's first screen: circle, notifications, create. */
function RootBar() {
  const { boot, circle, select } = useApp();
  const { accent } = useTheme();
  const [create, setCreate] = useState<
    "task" | "mood" | "streak" | "screen-time" | null
  >(null);
  const notifications = useResource<{ unreadCount: number }>(
    circle ? "/api/notifications" : null,
  );
  const unread = notifications.data?.unreadCount ?? 0;
  const circles = boot?.circles ?? [];
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Menu
          accessibilityLabel={`${circle?.name ?? "Your circles"}, switch circle`}
        >
          <Stack.Toolbar.Label>{circle?.name ?? "Circles"}</Stack.Toolbar.Label>
          {circles.map((item) => (
            <Stack.Toolbar.MenuAction
              key={item.id}
              isOn={item.id === circle?.id}
              subtitle={item.role === "OWNER" ? "Owner" : "Member"}
              onPress={() => {
                if (item.id !== circle?.id) void select(item.id);
              }}
            >
              {item.name}
            </Stack.Toolbar.MenuAction>
          ))}
          <Stack.Toolbar.MenuAction
            icon="plus.circle"
            onPress={() => go("/circles")}
          >
            Create or join a circle
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel={
            unread ? `Notifications, ${unread} unread` : "Notifications"
          }
          onPress={() => go("/notifications")}
        >
          <Stack.Toolbar.Icon sf={unread ? "bell.badge" : "bell"} />
          {unread > 0 && (
            <Stack.Toolbar.Badge>
              {unread > 99 ? "99+" : String(unread)}
            </Stack.Toolbar.Badge>
          )}
        </Stack.Toolbar.Button>
        <Stack.Toolbar.Menu
          icon="plus"
          variant="prominent"
          tintColor={accent}
          accessibilityLabel="Create a task, check-in, streak, screen-time post, or sleep entry"
        >
          <Stack.Toolbar.MenuAction
            icon="checklist"
            onPress={() => setCreate("task")}
          >
            Task
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="face.smiling"
            onPress={() => setCreate("mood")}
          >
            Check-in
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="flame"
            onPress={() => setCreate("streak")}
          >
            Streak
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="iphone"
            onPress={() => setCreate("screen-time")}
          >
            Screen time
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="moon" onPress={() => go("/sleep")}>
            Sleep
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {create === "task" && <TaskForm close={() => setCreate(null)} />}
      {create === "mood" && <MoodForm close={() => setCreate(null)} />}
      {create === "streak" && <StreakForm close={() => setCreate(null)} />}
      {create === "screen-time" && (
        <ScreenTimeForm close={() => setCreate(null)} />
      )}
    </>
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
        colors={[alpha(accent, 0.12), alpha(accent, 0.03), "transparent"]}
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

const pad = { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 };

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

/**
 * A page under the native navigation bar and tab bar. The scroll view must
 * be the first native view so iOS can collapse the large title and shrink
 * the tab bar as it scrolls.
 */
export function Screen<T>({
  children,
  title,
  root = false,
  list,
}: {
  children?: ReactNode;
  title?: string;
  /** The first screen of a tab: large title and the shared bar items. */
  root?: boolean;
  list?: ScreenList<T>;
}) {
  const navigation = useNavigation();
  const { accent } = useTheme();
  const { circle, reload, error } = useApp();
  const network = useNetworkState();
  const [refreshing, setRefreshing] = useState(false);
  useLayoutEffect(() => {
    navigation.setOptions({
      headerLargeTitle: root,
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
          await Promise.all([refetchVisible(), reload()]);
        } finally {
          setRefreshing(false);
        }
      }}
    />
  );
  const header = (
    <>
      <Backdrop scrolling />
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
  const bar = root && circle ? <RootBar /> : null;
  const common = {
    style: { flex: 1, backgroundColor: c.bg },
    contentInsetAdjustmentBehavior: "automatic" as const,
    keyboardShouldPersistTaps: "handled" as const,
    keyboardDismissMode: "on-drag" as const,
    refreshControl,
  };
  if (list)
    return (
      <>
        <FlatList
          {...common}
          data={list.data}
          keyExtractor={list.key}
          renderItem={({ item }) => list.render(item)}
          ListHeaderComponent={
            <View style={{ gap: 20, marginBottom: children ? 20 : 4 }}>
              {header}
            </View>
          }
          ItemSeparatorComponent={Gap}
          ListEmptyComponent={list.empty}
          ListFooterComponent={
            list.footer ? (
              <View style={{ marginTop: 20 }}>{list.footer}</View>
            ) : undefined
          }
          onEndReached={list.more}
          onEndReachedThreshold={1.5}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={7}
          removeClippedSubviews={Platform.OS !== "web"}
          contentContainerStyle={pad}
        />
        {bar}
      </>
    );
  return (
    <>
      <ScrollView {...common} contentContainerStyle={{ ...pad, gap: 20 }}>
        {header}
      </ScrollView>
      {bar}
    </>
  );
}
function Gap() {
  return <View style={{ height: 16 }} />;
}
