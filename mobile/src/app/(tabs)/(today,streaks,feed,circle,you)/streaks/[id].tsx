import { useLocalSearchParams } from "expo-router";
import { StreakDetail } from "../../../../features/streaks";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen title="Streak">
      <StreakDetail id={id} />
    </Screen>
  );
}
