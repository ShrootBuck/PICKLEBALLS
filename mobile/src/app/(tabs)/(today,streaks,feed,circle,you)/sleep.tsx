import { Stack } from "expo-router";
import { Platform, View } from "react-native";
import { useApp } from "../../../data/state";
import { Sleep } from "../../../features/sleep";
import { Screen } from "../../../ui/shell";

export default function Page() {
  const { circle } = useApp();
  return (
    <Screen title="Sleep">
      {/* Expo web floats the tabs over the native header. */}
      {Platform.OS === "web" && (
        <>
          <Stack.Screen options={{ headerShown: false }} />
          <View style={{ height: 52 }} />
        </>
      )}
      {circle && <Sleep key={circle.id} circleId={circle.id} />}
    </Screen>
  );
}
