import { useLocalSearchParams } from "expo-router";
import { PostDetail } from "../../../../../features/feed";
import { Screen } from "../../../../../ui/shell";

export default function Page() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  return (
    <Screen title="Post">
      <PostDetail kind={kind} id={id} />
    </Screen>
  );
}
