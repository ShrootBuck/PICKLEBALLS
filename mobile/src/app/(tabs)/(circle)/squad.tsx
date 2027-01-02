import { router, useLocalSearchParams } from "expo-router";
import { Moon, Shield, Smartphone } from "lucide-react-native";
import { useApp } from "../../../data/state";
import { feedList, Members, useFeed } from "../../../features/feed";
import { History } from "../../../features/more";
import { Card, go, Row, Tabs } from "../../../ui/kit";
import { Screen } from "../../../ui/shell";

type View = "review" | "members" | "log";
const views: { value: View; label: string }[] = [
  { value: "review", label: "Review" },
  { value: "members", label: "Members" },
  { value: "log", label: "Activity" },
];

export default function Page() {
  const { circle } = useApp();
  const query = useLocalSearchParams<{ view?: string }>();
  const view =
    views.find((item) => item.value === query.view)?.value ?? "review";
  const feed = useFeed(view === "review" ? "filter=review" : null);
  return (
    <Screen
      root="circle"
      list={feedList(feed, {
        review: true,
        hidden: view !== "review",
      })}
    >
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
    </Screen>
  );
}
