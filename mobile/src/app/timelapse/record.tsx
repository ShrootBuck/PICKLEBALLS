import { router, Stack, useLocalSearchParams } from "expo-router";
import { TimelapseFlow } from "../../features/timelapse";

export default function Page() {
  const { focus, task, from } = useLocalSearchParams<{
    focus?: string;
    task?: string;
    from?: string;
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
      <TimelapseFlow
        initialFocus={focus}
        taskId={task}
        fromLibrary={from === "library"}
        close={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
    </>
  );
}
