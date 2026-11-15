import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useResource } from "../../../data/state";
import { Feed, Members } from "../../../features/feed";
import { History, ScreenTime } from "../../../features/more";
import { Loading, Notice, replace, Segmented } from "../../../ui/kit";
import { Screen } from "../../../ui/shell";

type View = "review" | "members" | "log" | "screen-time";
const views: { value: View; label: string }[] = [
  { value: "review", label: "Review" },
  { value: "members", label: "Members" },
  { value: "log", label: "Activity" },
  { value: "screen-time", label: "Screen time" },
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
  const requested = views.find((item) => item.value === query.view)?.value;
  const [view, setView] = useState<View>(requested ?? "review");
  useEffect(() => {
    if (requested) setView(requested);
  }, [requested]);
  return (
    <Screen root title="Circle">
      {typeof query.focus === "string" ? (
        <LegacyFocus id={query.focus} />
      ) : (
        <>
          <Segmented options={views} value={view} onChange={setView} />
          {view === "members" ? (
            <Members />
          ) : view === "log" ? (
            <History activity />
          ) : view === "screen-time" ? (
            <ScreenTime />
          ) : (
            <Feed review />
          )}
        </>
      )}
    </Screen>
  );
}
