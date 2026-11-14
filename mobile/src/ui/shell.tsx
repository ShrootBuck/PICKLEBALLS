import { useNetworkState } from "expo-network";
import { router, usePathname } from "expo-router";
import * as SecureStore from "expo-secure-store";
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  CircleUserRound,
  Flame,
  Home,
  LayoutList,
  Settings,
  Users,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BannerSnapshot } from "../../../lib/banner-types";
import { useApp, useResource } from "../data/state";
import {
  Brand,
  Button,
  c,
  Glass,
  go,
  IconButton,
  layout,
  Notice,
  Row,
  T,
  useAccent,
} from "./kit";

const tabs = [
  { label: "Today", path: "/", icon: Home },
  { label: "Feed", path: "/feed", icon: LayoutList },
  { label: "Streaks", path: "/streaks", icon: Flame },
  { label: "Circle", path: "/squad", icon: Users },
  { label: "You", path: "/profile", icon: CircleUserRound },
];
function navFor(path: string) {
  if (path.startsWith("/streaks")) return "/streaks";
  if (path.startsWith("/feed") || path.startsWith("/posts")) return "/feed";
  if (
    ["/squad", "/members", "/history", "/screen-time"].some((p) =>
      path.startsWith(p),
    )
  )
    return "/squad";
  if (path !== "/") return "/profile";
  return "/";
}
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
          <View
            key={banner.id}
            style={{
              padding: 13,
              gap: 6,
              backgroundColor: c.card,
              borderRadius: 15,
              borderLeftWidth: 3,
              borderLeftColor: banner.color,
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
export function Shell({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const inset = useSafeAreaInsets();
  const path = usePathname();
  const selected = navFor(path);
  const accent = useAccent();
  const { boot, circle, refresh, reload, error } = useApp();
  const network = useNetworkState();
  const [refreshing, setRefreshing] = useState(false);
  const contentWidth =
    path === "/feed" || path.startsWith("/posts/")
      ? 780
      : path === "/settings"
        ? 840
        : 1200;
  const notifications = useResource<{ unreadCount: number }>(
    circle ? "/api/notifications" : null,
  );
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg }}>
      {wide && (
        <View
          style={{
            width: 240,
            padding: 24,
            paddingTop: Math.max(inset.top, 36),
            borderRightWidth: 1,
            borderRightColor: "#25272f",
            gap: 44,
            backgroundColor: "#14161a",
          }}
        >
          <Brand />
          <View style={{ gap: 6 }}>
            {tabs.map((tab) => {
              const active = selected === tab.path;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  key={tab.path}
                  onPress={() => path !== tab.path && go(tab.path)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    gap: 13,
                    alignItems: "center",
                    paddingHorizontal: 14,
                    paddingVertical: 14,
                    borderRadius: 16,
                    opacity: pressed ? 0.7 : 1,
                    backgroundColor: active ? "#2a252f" : "transparent",
                    borderWidth: 1,
                    borderColor: active ? "#43343f" : "transparent",
                  })}
                >
                  <tab.icon size={20} color={active ? accent : c.muted} />
                  <T
                    size={15}
                    weight={active ? "600" : "400"}
                    color={active ? accent : c.muted}
                  >
                    {tab.label}
                  </T>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flex: 1 }} />
          <View style={{ gap: 14 }}>
            <Row
              title="Settings"
              icon={Settings}
              onPress={() => go("/settings")}
            />
            <View style={{ height: 1, backgroundColor: c.edge }} />
            <Row
              title={boot?.viewer?.name ?? "Pickle Balls"}
              detail={circle?.name ?? "Choose a circle"}
              onPress={() => go("/profile")}
            />
          </View>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View
          style={{
            paddingTop: Math.max(inset.top, wide ? 20 : 8),
            paddingHorizontal: wide ? 40 : 22,
            paddingBottom: 16,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            alignSelf: "center",
            width: "100%",
            maxWidth: contentWidth,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${circle?.name ?? "Your circles"}, switch circle`}
            onPress={() => go("/circles")}
            style={[
              layout.row,
              { flexShrink: 1, minHeight: 44, paddingRight: 12 },
            ]}
          >
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                backgroundColor: "#302630",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Users size={16} color={c.pink} />
            </View>
            <T size={14} weight="500" lines={1} style={{ flexShrink: 1 }}>
              {circle?.name ?? "Your circles"}
            </T>
            <ChevronDown size={14} color={c.muted} />
          </Pressable>
          <View>
            <IconButton
              icon={Bell}
              label="Notifications"
              onPress={() => go("/notifications")}
            />
            {(notifications.data?.unreadCount ?? 0) > 0 && (
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: accent,
                  position: "absolute",
                  top: 4,
                  right: 4,
                }}
              />
            )}
          </View>
        </View>
        <ScrollView
          key={path}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingHorizontal: wide ? 40 : 22,
            paddingTop: wide ? 24 : 12,
            paddingBottom: wide ? 40 : 115 + inset.bottom,
            gap: 28,
            alignSelf: "center",
            width: "100%",
            maxWidth: contentWidth,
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
          {!["/", "/feed", "/streaks", "/squad", "/profile"].includes(path) && (
            <Button
              label="Back"
              icon={ArrowLeft}
              kind="plain"
              onPress={() => (router.canGoBack() ? router.back() : go("/"))}
            />
          )}
          <Announcements />
          <Notice
            message={
              network.isConnected === false
                ? "You're offline. Reconnect to load updates and save changes."
                : error
            }
          />
          {refreshing && Platform.OS === "web" && (
            <ActivityIndicator accessibilityLabel="Refreshing" color={accent} />
          )}
          {children}
        </ScrollView>
        {!wide && (
          <Glass
            style={{
              position: "absolute",
              bottom: Math.max(inset.bottom, 14),
              alignSelf: "center",
              width: "92%",
              maxWidth: 440,
              borderRadius: 34,
              flexDirection: "row",
              paddingVertical: 7,
              paddingHorizontal: 7,
            }}
          >
            {tabs.map((tab) => {
              const active = selected === tab.path;
              return (
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  key={tab.path}
                  accessibilityLabel={tab.label}
                  onPress={() => path !== tab.path && go(tab.path)}
                  style={{
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    minHeight: 52,
                    borderRadius: 28,
                    backgroundColor: active
                      ? "rgba(255,255,255,0.1)"
                      : "transparent",
                  }}
                >
                  <tab.icon
                    color={active ? accent : c.muted}
                    size={21}
                    strokeWidth={active ? 2.2 : 1.7}
                  />
                  <T
                    size={10}
                    lines={1}
                    style={{ maxWidth: "100%" }}
                    weight={active ? "700" : "500"}
                    color={active ? accent : c.muted}
                  >
                    {tab.label}
                  </T>
                </Pressable>
              );
            })}
          </Glass>
        )}
      </View>
    </View>
  );
}
