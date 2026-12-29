import { router, useLocalSearchParams } from "expo-router";
import { Moon, Shield, Smartphone } from "lucide-react-native";
import { useEffect } from "react";
import { useApp, useResource } from "../../../data/state";
import { feedList, Members, useFeed } from "../../../features/feed";
import { History } from "../../../features/more";
import { Card, go, Loading, Notice, Row, replace, Tabs } from "../../../ui/kit";
import { Screen } from "../../../ui/shell";

type View = "review" | "members" | "log";
const views: { value: View; label: string }[] = [
  { value: "review", label: "Review" },
  { value: "members", label: "Members" },
  { value: "log", label: "Activity" },
];

/** Old notification links pointed at a post through the review queue. */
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

export default function Page() {
  const { circle } = useApp();
  const query = useLocalSearchParams<{ view?: string; focus?: string }>();
  // Screen time moved to its own page; old links still land there.
  useEffect(() => {
    if (query.view === "screen-time") replace("/screen-time");
  }, [query.view]);
  const view =
    views.find((item) => item.value === query.view)?.value ?? "review";
  const focus = typeof query.focus === "string" ? query.focus : null;
  const feed = useFeed(!focus && view === "review" ? "filter=review" : null);
  return (
    <Screen
      root="circle"
      list={feedList(feed, {
        review: true,
        hidden: !!focus || view !== "review",
      })}
    >
      {focus ? (
        <LegacyFocus id={focus} />
      ) : (
        <>
          <Tabs
            fill
            options={views}
            value={view}
            onChange={(view) => router.setParams({ view })}
          />
          {view === "members" ? (
            <>
              <Members embedded />
              <Card list>
                {circle?.role === "OWNER" && (
                  <Row
                    icon={Shield}
                    title="Owner tools"
                    detail="Invite friends and manage this circle"
                    onPress={() => go("/admin")}
                  />
                )}
                <Row
                  icon={Smartphone}
                  title="Screen time leaderboard"
                  onPress={() => go("/screen-time")}
                />
                <Row icon={Moon} title="Sleep" onPress={() => go("/sleep")} />
              </Card>
            </>
          ) : view === "log" ? (
            <History activity embedded />
          ) : null}
        </>
      )}
    </Screen>
  );
}
