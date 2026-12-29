import { NativeTabs } from "expo-router/native-tabs";
import { Platform, ScrollView, View } from "react-native";
import type { MobileToday } from "../../../../lib/mobile-types";
import { useApp, useResource } from "../../data/state";
import { Circles, SignIn } from "../../features/account";
import { PersonalSleep } from "../../features/sleep";
import { c, Loading, useTheme } from "../../ui/kit";
import { Backdrop } from "../../ui/shell";

if (Platform.OS === "web") require("../../ui/tabs.css");

export const unstable_settings = { anchor: "(today)" };

export default function Layout() {
  const { boot, circle, error } = useApp();
  const { accent } = useTheme();
  // Shares Today's cached copy, so the badge costs no extra request.
  const today = useResource<MobileToday>(circle ? "/api/mobile/today" : null);
  const verdicts = today.data?.verdicts ?? 0;
  if (!boot)
    return (
      <View
        style={{ flex: 1, backgroundColor: c.bg, justifyContent: "center" }}
      >
        <Loading error={error} />
      </View>
    );
  if (!boot.viewer) return <SignIn />;
  if (!circle)
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: c.bg }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, paddingTop: 32, gap: 20 }}
      >
        <Backdrop scrolling />
        <Circles standalone />
        <PersonalSleep />
      </ScrollView>
    );
  return (
    <NativeTabs
      key={`${boot.viewer.id}:${circle.id}`}
      tintColor={accent}
      minimizeBehavior="never"
    >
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
        {verdicts > 0 && (
          <NativeTabs.Trigger.Badge>
            {verdicts > 99 ? "99+" : String(verdicts)}
          </NativeTabs.Trigger.Badge>
        )}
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
