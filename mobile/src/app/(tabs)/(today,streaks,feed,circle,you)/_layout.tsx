import { Stack } from "expo-router";
import { Platform } from "react-native";
import { c, useTheme } from "../../../ui/kit";

// Detail screens are shared, so a push stays inside the tab it started from.
export const unstable_settings = {
  today: { anchor: "index" },
  streaks: { anchor: "streaks/index" },
  feed: { anchor: "feed" },
  circle: { anchor: "squad" },
  you: { anchor: "profile" },
};

export default function Layout() {
  const { accent } = useTheme();
  return (
    <Stack
      screenOptions={{
        // A transparent bar lets iOS draw its own Liquid Glass over the content.
        headerTransparent: Platform.OS === "ios",
        headerStyle:
          Platform.OS === "web" ? { backgroundColor: c.bg } : undefined,
        headerShadowVisible: false,
        headerTintColor: accent,
        headerTitleStyle: { color: c.text },
        headerLargeTitleStyle: { color: c.text },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: c.bg },
      }}
    />
  );
}
