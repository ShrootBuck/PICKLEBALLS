import { useLocalSearchParams } from "expo-router";
import { Today } from "../../../features/tasks";
import { Screen } from "../../../ui/shell";

export default function Page() {
  const { focus } = useLocalSearchParams<{ focus: string }>();
  return (
    <Screen root title="Today">
      <Today initialTask={focus} />
    </Screen>
  );
}
