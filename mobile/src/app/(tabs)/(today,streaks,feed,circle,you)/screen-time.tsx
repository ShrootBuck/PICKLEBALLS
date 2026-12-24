import { useLocalSearchParams } from "expo-router";
import { ScreenTime } from "../../../features/more";
import { Screen } from "../../../ui/shell";

export default function Page() {
  const { post } = useLocalSearchParams<{ post?: string }>();
  return (
    <Screen title="Screen time">
      <ScreenTime initialPost={post === "1"} />
    </Screen>
  );
}
