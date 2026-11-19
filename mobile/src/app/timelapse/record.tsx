import { Stack, useLocalSearchParams } from "expo-router";
import { Recorder } from "../../features/timelapse";

export default function Page() {
  const { focus, task } = useLocalSearchParams<{
    focus?: string;
    task?: string;
  }>();
  return (
    <>
      <Stack.Screen
        options={{
          presentation: "fullScreenModal",
          animation: "slide_from_bottom",
          gestureEnabled: false,
        }}
      />
      <Recorder initialFocus={focus} taskId={task} />
    </>
  );
}
