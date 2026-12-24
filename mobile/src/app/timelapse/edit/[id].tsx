import { Stack, useLocalSearchParams } from "expo-router";
import { TimelapseEditor } from "../../../features/timelapse-editor";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <TimelapseEditor key={id} id={id} />
    </>
  );
}
