import { useLocalSearchParams } from "expo-router";
import { ScrollView, View } from "react-native";
import { useApp } from "../../data/state";
import { Circles, SignIn } from "../../features/account";
import { c, Loading } from "../../ui/kit";
import { Backdrop } from "../../ui/shell";

export default function Page() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { boot, error } = useApp();
  if (!boot)
    return (
      <View
        style={{ flex: 1, backgroundColor: c.bg, justifyContent: "center" }}
      >
        <Loading error={error} />
      </View>
    );
  if (!boot.viewer) return <SignIn inviteToken={token} />;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, paddingTop: 32, gap: 20 }}
    >
      <Backdrop scrolling />
      <Circles standalone inviteToken={token} />
    </ScrollView>
  );
}
