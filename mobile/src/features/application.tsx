import { useLocalSearchParams, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useApp, useResource } from "../data/state";
import {
  Button,
  Card,
  c,
  go,
  Heading,
  Loading,
  Notice,
  replace,
  T,
} from "../ui/kit";
import { Shell } from "../ui/shell";
import { Circles, Notifications, Profile, Settings, SignIn } from "./account";
import { Discussion, Feed, Members, PostDetail } from "./feed";
import {
  Admin,
  Banners,
  Changelog,
  History,
  Privacy,
  ScreenTime,
} from "./more";
import { StreakDetail, Streaks } from "./streaks";
import { Today } from "./tasks";

export default function Application() {
  const path = usePathname();
  const query = useLocalSearchParams<Record<string, string | string[]>>();
  const { boot, circle, error, select } = useApp();
  const [switchError, setSwitchError] = useState("");
  const requested = typeof query.circle === "string" ? query.circle : undefined;
  useEffect(() => {
    setSwitchError("");
    if (requested && boot?.viewer && requested !== circle?.id) {
      if (!boot.circles.some((c) => c.id === requested)) {
        setSwitchError("You are not a member of this circle.");
        return;
      }
      void select(requested).catch((e) => setSwitchError(e.message));
    }
  }, [requested, circle?.id, boot, select]);
  const parts = path.split("/").filter(Boolean);
  const token = parts[0] === "join" ? parts[1] : undefined;
  if (path === "/privacy")
    return (
      <Shell>
        <Privacy />
      </Shell>
    );
  if (!boot)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: c.bg,
          justifyContent: "center",
          padding: 24,
        }}
      >
        <Loading error={error} />
      </View>
    );
  if (!boot.viewer) return <SignIn inviteToken={token} />;
  if (switchError)
    return (
      <Shell>
        <Notice message={switchError} />
      </Shell>
    );
  if (requested && requested !== circle?.id)
    return (
      <Shell>
        <Loading />
      </Shell>
    );
  if (!circle || path === "/circles" || token)
    return (
      <Shell>
        <Circles inviteToken={token} />
      </Shell>
    );
  let screen: React.ReactNode;
  if (path === "/" || path === "/sign-in" || path === "/sign-up")
    screen = (
      <Today
        initialTask={typeof query.focus === "string" ? query.focus : undefined}
      />
    );
  else if (path === "/feed") screen = <Feed />;
  else if (path === "/squad" && typeof query.focus === "string")
    screen = <LegacyFocus id={query.focus} />;
  else if (path === "/squad")
    screen =
      query.view === "members" ? (
        <Members />
      ) : query.view === "log" ? (
        <History activity />
      ) : (
        <Feed review />
      );
  else if (path === "/streaks") screen = <Streaks />;
  else if (parts[0] === "streaks" && parts[1])
    screen = <StreakDetail id={parts[1]} />;
  else if (path === "/profile") screen = <Profile />;
  else if (parts[0] === "members" && parts[1])
    screen = <Profile id={parts[1]} />;
  else if (parts[0] === "posts" && parts[1] && parts[2])
    screen = <PostDetail kind={parts[1]} id={parts[2]} />;
  else if (parts[0] === "tasks" && parts[1])
    screen = <Discussion type="COMMITMENT" id={parts[1]} />;
  else if (path === "/settings") screen = <Settings />;
  else if (path === "/screen-time") screen = <ScreenTime />;
  else if (path === "/history") screen = <History />;
  else if (path === "/notifications") screen = <Notifications />;
  else if (path === "/changelog") screen = <Changelog />;
  else if (path === "/admin") screen = <Admin />;
  else if (path.startsWith("/superadmin")) screen = <Banners />;
  else if (path.startsWith("/messages") || path.startsWith("/bucket-list"))
    screen = (
      <>
        <Heading title="Back to the essentials" />
        <Card>
          <T>
            Messaging and the bucket list have been retired. Your tasks, habits,
            and circle are ready for you.
          </T>
          <Button
            label="Go to Today"
            kind="primary"
            onPress={() => replace("/")}
          />
        </Card>
      </>
    );
  else
    screen = (
      <>
        <Heading title="Page not found" />
        <Button label="Go to Today" onPress={() => replace("/")} />
      </>
    );
  return (
    <Shell>
      {path === "/squad" && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[
            ["Reviews", "/squad"],
            ["Members", "/squad?view=members"],
            ["History", "/history"],
            ["Screen time", "/screen-time"],
          ].map(([label, route]) => (
            <Button key={label} label={label} onPress={() => go(route)} />
          ))}
        </View>
      )}
      {screen}
    </Shell>
  );
}

function LegacyFocus({ id }: { id: string }) {
  const { data, error } = useResource<{ path: string | null }>(
    `/api/mobile/legacy-focus?id=${encodeURIComponent(id)}`,
  );
  useEffect(() => {
    if (data?.path) replace(data.path);
  }, [data?.path]);
  return data && !data.path ? (
    <Notice message="This post is no longer available." />
  ) : (
    <Loading error={error} />
  );
}
