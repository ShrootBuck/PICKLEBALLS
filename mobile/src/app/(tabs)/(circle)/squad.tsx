import { useLocalSearchParams } from "expo-router";
import { Moon, Smartphone } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useResource } from "../../../data/state";
import { feedList, Members, useFeed } from "../../../features/feed";
import { History } from "../../../features/more";
import {
  Card,
  go,
  Loading,
  Notice,
  Row,
  replace,
  Segmented,
} from "../../../ui/kit";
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
  const query = useLocalSearchParams<{ view?: string; focus?: string }>();
  // Screen time moved to its own page; old links still land there.
  useEffect(() => {
    if (query.view === "screen-time") replace("/screen-time");
  }, [query.view]);
  const requested = views.find((item) => item.value === query.view)?.value;
  const [view, setView] = useState<View>(requested ?? "review");
  useEffect(() => {
    if (requested) setView(requested);
  }, [requested]);
  const focus = typeof query.focus === "string" ? query.focus : null;
  const feed = useFeed(!focus && view === "review" ? "filter=review" : null);
  return (
    <Screen
      root
      title="Circle"
      list={
        !focus && view === "review"
          ? feedList(feed, { review: true })
          : undefined
      }
    >
      {focus ? (
        <LegacyFocus id={focus} />
      ) : (
        <>
          <Segmented options={views} value={view} onChange={setView} />
          {view === "members" ? (
            <>
              <Members embedded />
              <Card list>
                <Row
                  icon={Smartphone}
                  title="Screen time leaderboard"
                  detail="See how everyone's week went."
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
