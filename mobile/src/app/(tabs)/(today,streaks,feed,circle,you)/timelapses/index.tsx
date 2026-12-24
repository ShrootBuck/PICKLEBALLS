import { Stack } from "expo-router";
import { TimelapseLibrary } from "../../../../features/timelapse";

export default function Page() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: "Timelapses" }} />
      <TimelapseLibrary />
    </>
  );
}
