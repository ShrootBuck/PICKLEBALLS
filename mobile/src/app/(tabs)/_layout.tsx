import { NativeTabs } from "expo-router/native-tabs";
import { View } from "react-native";
import { useApp } from "../../data/state";
import { Circles, SignIn } from "../../features/account";
import { Button, c, go, Loading, useTheme } from "../../ui/kit";
import { Backdrop } from "../../ui/shell";

export const unstable_settings = { anchor: "(today)" };

export default function Layout() {
  const { boot, circle, error } = useApp();
  const { accent } = useTheme();
  if (!boot)
    return (
      <View
        style={{ flex: 1, backgroundColor: c.bg, justifyContent: "center" }}
      >
        <Loading error={error} />
        {!!error && (
          <Button
            label="Explore demo circle"
            kind="outline"
            onPress={() => go("/demo")}
          />
        )}
      </View>
    );
  if (!boot.viewer) return <SignIn />;
  if (!circle)
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Backdrop />
        <View style={{ flex: 1, padding: 16, paddingTop: 80, gap: 20 }}>
          <Circles />
        </View>
      </View>
    );
  return (
    <NativeTabs tintColor={accent} minimizeBehavior="onScrollDown">
      <NativeTabs.Trigger name="(today)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "sun.max", selected: "sun.max.fill" }}
        />
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(streaks)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "flame", selected: "flame.fill" }}
        />
        <NativeTabs.Trigger.Label>Streaks</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(feed)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "newspaper", selected: "newspaper.fill" }}
        />
        <NativeTabs.Trigger.Label>Feed</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(circle)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "person.2", selected: "person.2.fill" }}
        />
        <NativeTabs.Trigger.Label>Circle</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(you)">
        <NativeTabs.Trigger.Icon
          sf={{
            default: "person.crop.circle",
            selected: "person.crop.circle.fill",
          }}
        />
        <NativeTabs.Trigger.Label>You</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
