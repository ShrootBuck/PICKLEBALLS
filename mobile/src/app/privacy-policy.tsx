import { Stack } from "expo-router";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Privacy } from "../features/more";
import { c } from "../ui/kit";

export default function PublicPrivacy() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }}>
        <Privacy standalone />
      </ScrollView>
    </SafeAreaView>
  );
}
