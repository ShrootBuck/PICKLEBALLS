import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { Geist_700Bold } from "@expo-google-fonts/geist/700Bold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppProvider } from "../data/state";
import { AppearanceProvider } from "../ui/kit";
export default function Layout() {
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
          backgroundColor: "#101114",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color="#f5b5cd" />
      </View>
    );
  return (
    <SafeAreaProvider>
      <AppProvider>
        <AppearanceProvider>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: "#101013" },
              animation: "fade",
            }}
          />
        </AppearanceProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
