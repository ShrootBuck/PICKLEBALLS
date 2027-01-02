import type { ErrorBoundaryProps } from "expo-router";
import {
  ClipboardList,
  History,
  Moon,
  Smartphone,
  Timer,
  UserRound,
} from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import type { SocialMember } from "../../../lib/social-types";
import { useApp, useResource } from "../data/state";
import { timelapseSupported } from "../data/timelapses";
import {
  Avatar,
  alpha,
  Button,
  Card,
  c,
  Empty,
  go,
  Loading,
  layout,
  T,
  Tabs,
  useAccent,
} from "../ui/kit";
import { Screen } from "../ui/shell";
import { type Shortcut, Shortcuts } from "../ui/shortcuts";
import { feedList, useFeed } from "./feed";
import { Streaks } from "./streaks";
import { TaskRow } from "./tasks";

type Tab = "posts" | "tasks" | "streaks";
const tabs: { label: string; value: Tab }[] = [
  { value: "posts", label: "Posts" },
  { value: "tasks", label: "Tasks" },
  { value: "streaks", label: "Streaks" },
];

function PersonalTools() {
  const items: Shortcut[] = [
    { label: "History", icon: History, onPress: () => go("/history") },
    {
      label: "Sleep",
      icon: Moon,
      color: "#c4afff",
      onPress: () => go("/sleep"),
    },
    {
      label: "Screen time",
      icon: Smartphone,
      color: c.mint,
      onPress: () => go("/screen-time"),
    },
  ];
  if (timelapseSupported)
    items.push({
      label: "Timelapses",
      icon: Timer,
      color: c.amber,
      onPress: () => go("/timelapses"),
    });
  return <Shortcuts items={items} />;
}

export function Profile({ id }: { id?: string }) {
  const { boot, circle } = useApp();
  const viewer = boot?.viewer;
  const target = id ?? viewer?.id;
  const mine = !!target && target === viewer?.id;
  const [tab, setTab] = useState<Tab>("posts");
  const accent = useAccent();
  // Never gate account controls on the members endpoint. A peer must still be
  // visible in this circle before we request their activity.
  const members = useResource<SocialMember[]>(
    !mine || tab === "tasks" ? "/api/mobile/members" : null,
  );
  const member = Array.isArray(members.data)
    ? members.data.find((row) => row?.id === target)
    : undefined;
  const person = mine ? viewer : member;
  const tasks = member?.tasks;
  const feed = useFeed(
    person && tab === "posts"
      ? `memberId=${encodeURIComponent(person.id)}`
      : null,
  );

  // Keep one virtualized list mounted through loading and segment changes.
  const showPosts = person && tab === "posts";
  const unavailable =
    members.error ||
    (members.data ? "This member is no longer in your circle." : undefined);
  return (
    <Screen
      root={id ? undefined : "profile"}
      title={id ? "Profile" : undefined}
      list={feedList(feed, { mine: true, hidden: !showPosts })}
    >
      {person ? (
        <>
          <View style={[layout.row, { gap: 16, paddingVertical: 5 }]}>
            <View
              style={{
                padding: 4,
                borderWidth: 2,
                borderColor: alpha(accent, 0.65),
                borderRadius: 48,
              }}
            >
              <Avatar person={person} size={66} />
            </View>
            <View style={[layout.flex, { gap: 4 }]}>
              <T size={24} weight="700">
                {person.name}
              </T>
              <T color={c.muted}>
                {(mine ? circle?.role : member?.role) === "OWNER"
                  ? "Owner"
                  : "Member"}{" "}
                · {circle?.name}
              </T>
            </View>
          </View>
          {mine && <PersonalTools />}
          <Tabs fill options={tabs} value={tab} onChange={setTab} />
          {tab === "streaks" && <Streaks memberId={person.id} />}
          {tab === "tasks" &&
            (!Array.isArray(tasks) ? (
              <Loading error={unavailable} />
            ) : tasks.length ? (
              <Card list>
                {tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    onPress={() =>
                      go(
                        task.proof
                          ? `/posts/proof/${task.proof.id}`
                          : mine
                            ? `/?focus=${task.id}`
                            : `/tasks/${task.id}`,
                      )
                    }
                  />
                ))}
              </Card>
            ) : (
              <Empty icon={ClipboardList} title="No tasks today" />
            ))}
        </>
      ) : (
        <Loading error={unavailable} />
      )}
    </Screen>
  );
}

// Isolate a render failure in a profile or one of its posts from the other tabs.
export function ProfileError({ retry }: ErrorBoundaryProps) {
  const { cache } = useApp();
  return (
    <Screen title="Profile">
      <Empty
        icon={UserRound}
        title="Couldn't open this profile"
        action={
          <Button
            label="Try again"
            kind="primary"
            onPress={() => {
              cache.invalidate();
              void retry();
            }}
          />
        }
      />
      <Button label="Settings" full onPress={() => go("/settings")} />
      <Button label="Go to Today" full onPress={() => go("/")} />
    </Screen>
  );
}
