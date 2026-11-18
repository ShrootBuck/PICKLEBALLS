import { LinearGradient } from "expo-linear-gradient";
import { useNetworkState } from "expo-network";
import { Stack, useNavigation } from "expo-router";
import * as SecureStore from "expo-secure-store";
import type { ReactNode } from "react";
import { useEffect, useLayoutEffect, useState } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import type { BannerSnapshot } from "../../../lib/banner-types";
import { useApp, useResource } from "../data/state";
import { StreakForm } from "../features/streaks";
import { MoodForm, TaskForm } from "../features/tasks";
import {
  alpha,
  Button,
  c,
  Glass,
  go,
  Notice,
  radius,
  T,
  useTheme,
} from "./kit";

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
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      {data?.banners
        .filter(
          (banner) =>
            Date.parse(banner.startsAt) <= now &&
            Date.parse(banner.endsAt) > now &&
            !dismissed.includes(banner.id + banner.updatedAt),
        )
        .map((banner) => (
          <Glass
            key={banner.id}
            tint={alpha(banner.color, 0.28)}
            style={{
              paddingVertical: 14,
              paddingHorizontal: 18,
              gap: 6,
              borderRadius: radius.control,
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
          </Glass>
        ))}
    </>
  );
}

/** Native bar items for a tab's first screen: circle, notifications, create. */
function RootBar() {
  const { circle } = useApp();
  const { accent } = useTheme();
  const [create, setCreate] = useState<"task" | "mood" | "streak" | null>(null);
  const notifications = useResource<{ unreadCount: number }>(
    circle ? "/api/notifications" : null,
  );
  const unread = notifications.data?.unreadCount ?? 0;
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="person.2.circle"
          accessibilityLabel={`${circle?.name ?? "Your circles"}, switch circle`}
          onPress={() => go("/circles")}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={unread ? "bell.badge" : "bell"}
          accessibilityLabel={
            unread ? `Notifications, ${unread} unread` : "Notifications"
          }
          onPress={() => go("/notifications")}
        />
        <Stack.Toolbar.Menu
          icon="plus"
          variant="prominent"
          tintColor={accent}
          accessibilityLabel="Create a task, check-in, or streak"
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
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {create === "task" && <TaskForm close={() => setCreate(null)} />}
      {create === "mood" && <MoodForm close={() => setCreate(null)} />}
      {create === "streak" && <StreakForm close={() => setCreate(null)} />}
    </>
  );
}

/** Soft accent light behind the content, so glass has something to bend. */
export function Backdrop() {
  const { accent } = useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[alpha(accent, 0.34), alpha(accent, 0.08), "transparent"]}
        locations={[0, 0.42, 0.8]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: 620 }}
      />
      <LinearGradient
        colors={["transparent", alpha("#7c8cff", 0.16)]}
        start={{ x: 0.8, y: 0 }}
        end={{ x: 0.2, y: 1 }}
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          height: 420,
        }}
      />
    </View>
  );
}

/** A scrolling page under the native navigation bar and tab bar. */
export function Screen({
  children,
  title,
  root = false,
}: {
  children: ReactNode;
  title?: string;
  /** The first screen of a tab: large title and the shared bar items. */
  root?: boolean;
}) {
  const navigation = useNavigation();
  const { accent } = useTheme();
  const { circle, refresh, reload, error } = useApp();
  const network = useNetworkState();
  const [refreshing, setRefreshing] = useState(false);
  useLayoutEffect(() => {
    navigation.setOptions({
      headerLargeTitle: root,
      ...(title ? { title } : null),
    });
  }, [navigation, root, title]);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Backdrop />
      {root && circle && <RootBar />}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 12,
          paddingBottom: 32,
          gap: 20,
        }}
        refreshControl={
          <RefreshControl
            tintColor={accent}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              refresh();
              try {
                await reload();
              } finally {
                setRefreshing(false);
              }
            }}
          />
        }
      >
        <Announcements />
        <Notice
          message={
            network.isConnected === false
              ? "You're offline. Reconnect to load updates and save changes."
              : error
          }
        />
        {children}
      </ScrollView>
    </View>
  );
}
