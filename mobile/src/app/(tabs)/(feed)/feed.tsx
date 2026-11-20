import { feedList, useFeed } from "../../../features/feed";
import { Screen } from "../../../ui/shell";

export default function Page() {
  const feed = useFeed("filter=timeline");
  return <Screen root title="Feed" list={feedList(feed)} />;
}
