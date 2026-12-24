import { Stack, useLocalSearchParams } from "expo-router";
import { useApp } from "../../../data/state";
import { TimelapseEditor } from "../../../features/timelapse";
import { c, Loading, useAccent } from "../../../ui/kit";
import { Screen } from "../../../ui/shell";

// Replacing the full-screen recorder here preserves the originating tab and
// its stack. Pushing the nested You tab instead loses the Back destination.
export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { boot, circle, error } = useApp();
  const accent = useAccent();
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerTintColor: accent,
          headerTitleStyle: { color: c.text },
          headerStyle: { backgroundColor: c.bg },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
        }}
      />
      <Screen title="Edit timelapse">
        {circle ? (
          <TimelapseEditor key={id} id={id} />
        ) : (
          <Loading
            error={
              error ||
              (boot ? "Sign in to a circle to view this recording." : undefined)
            }
          />
        )}
      </Screen>
    </>
  );
}
