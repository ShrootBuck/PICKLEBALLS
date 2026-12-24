import { useLocalSearchParams } from "expo-router";
import { TimelapseEditor } from "../../../../features/timelapse";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen title="Timelapse">
      <TimelapseEditor key={id} id={id} />
    </Screen>
  );
}
