import { useNetworkState } from "expo-network";
import { router, useGlobalSearchParams, usePathname } from "expo-router";
import * as SecureStore from "expo-secure-store";
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  ChevronsUpDown,
  Flame,
  History,
  ListTodo,
  type LucideIcon,
  Newspaper,
  Plus,
  Smartphone,
  Smile,
  SunMedium,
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
import { StreakForm } from "../features/streaks";
import { MoodForm, TaskForm } from "../features/tasks";
import {
  Avatar,
  Brand,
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
  Tabs,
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
          <View
            key={banner.id}
            style={{
              paddingVertical: 12,
              paddingHorizontal: 14,
              gap: 6,
              backgroundColor: c.card,
              borderRadius: radius.control,
              borderWidth: 1,
              borderColor: c.edge,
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

type Destination = {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
};
const pages: Destination[] = [
  { id: "today", label: "Today", path: "/", icon: SunMedium },
  { id: "streaks", label: "Streaks", path: "/streaks", icon: Flame },
  { id: "feed", label: "Feed", path: "/feed", icon: Newspaper },
  { id: "review", label: "Review", path: "/squad", icon: CheckCheck },
  {
    id: "members",
    label: "Members",
    path: "/squad?view=members",
    icon: Users,
  },
  {
    id: "screen-time",
    label: "Screen time",
    path: "/screen-time",
    icon: Smartphone,
  },
  { id: "history", label: "History", path: "/history", icon: History },
];
const sections: Record<string, string[]> = {
  today: ["today", "streaks"],
  feed: ["feed"],
  circle: ["review", "members", "history", "screen-time"],
};
const tabs = [
  { section: "today", label: "Today", path: "/", icon: SunMedium },
  { section: "feed", label: "Feed", path: "/feed", icon: Newspaper },
  { section: "circle", label: "Circle", path: "/squad", icon: Users },
];
/** Where a route sits in the navigation, and what the header calls it. */
function locate(path: string, view?: string) {
  const at = (page: string | null, title: string, parent?: string) => ({
    page,
    title,
    parent,
    section:
      Object.keys(sections).find(
        (key) => page && sections[key].includes(page),
      ) ?? "you",
  });
  if (path === "/" || path === "/sign-in" || path === "/sign-up")
    return at("today", "Today");
  if (path.startsWith("/tasks")) return at("today", "Task", "Today");
  if (path === "/streaks") return at("streaks", "Streaks");
  if (path.startsWith("/streaks")) return at("streaks", "Streak", "Streaks");
  if (path === "/feed") return at("feed", "Feed");
  if (path.startsWith("/posts")) return at("feed", "Post", "Feed");
  if (path === "/squad")
    return view === "members"
      ? at("members", "Members", "Circle")
      : view === "log"
        ? at("history", "Activity log", "Circle")
        : at("review", "Review", "Circle");
  if (path.startsWith("/members")) return at("members", "Member", "Circle");
  if (path === "/history") return at("history", "History", "Circle");
  if (path === "/screen-time")
    return at("screen-time", "Screen time", "Circle");
  const titles: Record<string, string> = {
    "/profile": "You",
    "/settings": "Settings",
    "/notifications": "Notifications",
    "/circles": "Your circles",
    "/changelog": "What's new",
    "/admin": "Owner tools",
    "/privacy": "Privacy",
  };
  return at(
    null,
    titles[path] ??
      (path.startsWith("/superadmin")
        ? "Announcements"
        : path.startsWith("/join")
          ? "Your circles"
          : "Pickle Balls"),
  );
}
const roots = ["/", "/feed", "/streaks", "/squad", "/profile"];

function NavLink({
  item,
  active,
  expanded,
}: {
  item: Destination;
  active: boolean;
  expanded: boolean;
}) {
  const { accent, soft } = useTheme();
  const [hovered, setHovered] = useState(false);
  const color = active ? accent : hovered ? c.text : "#b4b4bd";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      onPress={() => go(item.path)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        gap: 12,
        alignItems: "center",
        justifyContent: expanded ? "flex-start" : "center",
        minHeight: expanded ? 42 : 44,
        paddingHorizontal: expanded ? 12 : 0,
        borderRadius: 10,
        opacity: pressed ? 0.7 : 1,
        backgroundColor: active ? soft : hovered ? c.subtle : "transparent",
      })}
    >
      <item.icon size={expanded ? 18 : 21} color={color} />
      {expanded && (
        <T size={13} weight={active ? "600" : "500"} color={color} lines={1}>
          {item.label}
        </T>
      )}
    </Pressable>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const sidebar = width >= 768;
  const expanded = width >= 1200;
  const inset = useSafeAreaInsets();
  const path = usePathname();
  const query = useGlobalSearchParams<{ view?: string }>();
  const here = locate(path, typeof query.view === "string" ? query.view : "");
  const { accent, soft } = useTheme();
  const { boot, circle, refresh, reload, error } = useApp();
  const network = useNetworkState();
  const [refreshing, setRefreshing] = useState(false);
  const [create, setCreate] = useState<
    "menu" | "task" | "mood" | "streak" | null
  >(null);
  const contentWidth = ["today", "streaks"].includes(here.page ?? "")
    ? 1120
    : 720;
  const gutter = sidebar ? 32 : 16;
  const notifications = useResource<{ unreadCount: number }>(
    circle ? "/api/notifications" : null,
  );
  const viewer = boot?.viewer;
  const sectionPages = sections[here.section] ?? [];
  const circleSwitch = (boxed: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${circle?.name ?? "Your circles"}, switch circle`}
      onPress={() => go("/circles")}
      style={({ pressed }) => [
        layout.row,
        { minHeight: 44, flexShrink: 1, opacity: pressed ? 0.7 : 1 },
        boxed && {
          minHeight: 58,
          padding: 8,
          borderWidth: 1,
          borderColor: c.edge,
          borderRadius: 12,
          backgroundColor: c.card,
        },
      ]}
    >
      {boxed && (
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 9,
            backgroundColor: soft,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <T size={13} weight="700" color={accent}>
            {(circle?.name ?? "P").slice(0, 1).toUpperCase()}
          </T>
        </View>
      )}
      <View style={{ flexShrink: 1, flexGrow: boxed ? 1 : 0 }}>
        {boxed && (
          <T size={11} color={c.muted}>
            Circle
          </T>
        )}
        <T size={boxed ? 13 : 15} weight="600" lines={1}>
          {circle?.name ?? "Your circles"}
        </T>
      </View>
      <ChevronsUpDown size={14} color={c.muted} />
    </Pressable>
  );
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg }}>
      {sidebar && (
        <View
          style={{
            width: expanded ? 232 : 80,
            paddingTop: Math.max(inset.top, 18),
            paddingHorizontal: expanded ? 16 : 12,
            paddingBottom: Math.max(inset.bottom, 12),
            borderRightWidth: 1,
            borderRightColor: c.edge,
            gap: 20,
            backgroundColor: c.sidebar,
          }}
        >
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Pickle Balls, Today"
            onPress={() => go("/")}
            style={{
              minHeight: 36,
              paddingHorizontal: expanded ? 8 : 0,
              justifyContent: "center",
              alignItems: expanded ? "flex-start" : "center",
            }}
          >
            <Brand compact={!expanded} />
          </Pressable>
          {expanded && circleSwitch(true)}
          {circle &&
            (expanded ? (
              <Button
                full
                kind="primary"
                icon={Plus}
                label="Create"
                onPress={() => setCreate("menu")}
              />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create"
                onPress={() => setCreate("menu")}
                style={({ pressed }) => ({
                  alignSelf: "center",
                  width: 44,
                  height: 42,
                  borderRadius: radius.control,
                  backgroundColor: accent,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Plus size={18} color={c.onAccent} />
              </Pressable>
            ))}
          <View accessibilityRole="menu" style={{ flex: 1, gap: 3 }}>
            {pages.map((item) => (
              <NavLink
                key={item.id}
                item={item}
                active={here.page === item.id}
                expanded={expanded}
              />
            ))}
          </View>
          {viewer && (
            <View
              style={{
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: c.edge,
              }}
            >
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Your profile and settings"
                onPress={() => go("/profile")}
                style={({ pressed }) => [
                  layout.row,
                  {
                    justifyContent: expanded ? "flex-start" : "center",
                    padding: expanded ? 8 : 4,
                    borderRadius: 12,
                    opacity: pressed ? 0.7 : 1,
                    backgroundColor:
                      here.section === "you" && !here.parent
                        ? soft
                        : "transparent",
                  },
                ]}
              >
                <Avatar person={viewer} size={36} />
                {expanded && (
                  <View style={layout.flex}>
                    <T weight="600" lines={1}>
                      {viewer.name}
                    </T>
                    <T size={12} color={c.muted} lines={1}>
                      Profile & settings
                    </T>
                  </View>
                )}
              </Pressable>
            </View>
          )}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View
          style={{
            paddingTop: inset.top,
            borderBottomWidth: 1,
            borderBottomColor: c.edge,
          }}
        >
          <View
            style={{
              minHeight: sidebar ? 60 : 56,
              paddingLeft: sidebar ? 28 : 16,
              paddingRight: sidebar ? 24 : 8,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            {!roots.includes(path) && (
              <View style={{ marginLeft: -10 }}>
                <IconButton
                  icon={ArrowLeft}
                  label="Back"
                  onPress={() => (router.canGoBack() ? router.back() : go("/"))}
                />
              </View>
            )}
            <View style={[layout.row, layout.flex]}>
              {expanded ? (
                <>
                  {here.parent && (
                    <>
                      <T size={13} weight="500" color={c.muted}>
                        {here.parent}
                      </T>
                      <T size={13} color={c.quiet}>
                        /
                      </T>
                    </>
                  )}
                  <T size={13} weight="500" lines={1}>
                    {here.title}
                  </T>
                </>
              ) : (
                circleSwitch(false)
              )}
            </View>
            <View>
              <IconButton
                icon={Bell}
                label="Notifications"
                onPress={() => go("/notifications")}
              />
              {(notifications.data?.unreadCount ?? 0) > 0 && (
                <View
                  pointerEvents="none"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: accent,
                    borderWidth: 1.5,
                    borderColor: c.bg,
                    position: "absolute",
                    top: sidebar ? 7 : 11,
                    right: sidebar ? 7 : 11,
                  }}
                />
              )}
            </View>
          </View>
        </View>
        {!sidebar && roots.includes(path) && sectionPages.length > 1 && (
          <View style={{ paddingHorizontal: 12 }}>
            <Tabs
              fill
              value={here.page}
              options={sectionPages.map((id) => ({
                value: id,
                label: pages.find((item) => item.id === id)?.label ?? "",
              }))}
              onChange={(id) =>
                id !== here.page &&
                go(pages.find((item) => item.id === id)?.path ?? "/")
              }
            />
          </View>
        )}
        <ScrollView
          key={path}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            paddingHorizontal: gutter,
            paddingTop: sidebar ? 36 : 24,
            paddingBottom: sidebar ? 64 : 40,
            gap: sidebar ? 28 : 24,
            alignSelf: "center",
            width: "100%",
            maxWidth: contentWidth + gutter * 2,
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
          {refreshing && Platform.OS === "web" && (
            <ActivityIndicator accessibilityLabel="Refreshing" color={accent} />
          )}
          {children}
        </ScrollView>
        {!sidebar && (
          <View
            accessibilityRole="tablist"
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingTop: 5,
              paddingHorizontal: 6,
              paddingBottom: Math.max(inset.bottom, 5),
              borderTopWidth: 1,
              borderTopColor: c.edge,
              backgroundColor: c.bg,
            }}
          >
            {[
              tabs[0],
              tabs[1],
              null,
              tabs[2],
              { section: "you", label: "You", path: "/profile", icon: null },
            ].map((tab) => {
              if (!tab)
                return (
                  <View key="create" style={{ flex: 1, alignItems: "center" }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Create a task, check-in, or streak"
                      disabled={!circle}
                      onPress={() => setCreate("menu")}
                      style={({ pressed }) => ({
                        width: 44,
                        height: 44,
                        borderRadius: 14,
                        backgroundColor: accent,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: !circle ? 0.4 : 1,
                        transform: [{ scale: pressed ? 0.92 : 1 }],
                      })}
                    >
                      <Plus size={22} color={c.onAccent} strokeWidth={2.2} />
                    </Pressable>
                  </View>
                );
              const active = here.section === tab.section;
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
                    gap: 3,
                    minHeight: 50,
                  }}
                >
                  <View
                    style={{
                      width: 44,
                      height: 28,
                      borderRadius: 10,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: active ? soft : "transparent",
                    }}
                  >
                    {tab.icon ? (
                      <tab.icon
                        color={active ? accent : c.muted}
                        size={22}
                        strokeWidth={active ? 2.2 : 1.8}
                      />
                    ) : (
                      <View
                        style={{
                          borderRadius: 14,
                          padding: 2,
                          borderWidth: 1,
                          borderColor: active ? accent : "transparent",
                        }}
                      >
                        <Avatar
                          person={viewer ?? { image: null, initials: "?" }}
                          size={22}
                        />
                      </View>
                    )}
                  </View>
                  <T
                    size={10}
                    lines={1}
                    weight={active ? "600" : "500"}
                    color={active ? accent : c.muted}
                  >
                    {tab.label}
                  </T>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      {create === "menu" && (
        <Sheet title="Create" close={() => setCreate(null)}>
          <Card list>
            <Row
              icon={ListTodo}
              title="Task"
              detail="Commit to something and post proof."
              onPress={() => setCreate("task")}
            />
            <Row
              icon={Smile}
              title="Check-in"
              detail="Share how you're feeling with your circle."
              onPress={() => setCreate("mood")}
            />
            <Row
              icon={Flame}
              title="Streak"
              detail="Build a habit or quit one, a day at a time."
              onPress={() => setCreate("streak")}
            />
          </Card>
        </Sheet>
      )}
      {create === "task" && <TaskForm close={() => setCreate(null)} />}
      {create === "mood" && <MoodForm close={() => setCreate(null)} />}
      {create === "streak" && <StreakForm close={() => setCreate(null)} />}
    </View>
  );
}
