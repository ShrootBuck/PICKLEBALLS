import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { Geist_700Bold } from "@expo-google-fonts/geist/700Bold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { markFirstRender } from "../data/observe";
import { AppProvider } from "../data/state";
import { PushEvents } from "../features/push";
import { AppearanceProvider } from "../ui/kit";
export default function Layout() {
  useEffect(markFirstRender, []);
  const [fontsReady, fontError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
  });
  if (!fontsReady && !fontError)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: "#111113",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color="#f5a0ce" />
      </View>
    );
  return (
    <SafeAreaProvider>
      <AppProvider>
        <AppearanceProvider>
          <PushEvents />
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: "#111113" },
              animation: "fade",
            }}
          />
        </AppearanceProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
