import { useLocalSearchParams } from "expo-router";
import { Discussion } from "../../../../features/feed";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen title="Task">
      <Discussion type="COMMITMENT" id={id} />
    </Screen>
  );
}
