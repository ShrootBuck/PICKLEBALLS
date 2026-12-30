import { router } from "expo-router";
import { Camera, Smile, Timer } from "lucide-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";
import { timelapseSupported } from "../../../data/timelapses";
import { feedList, useFeed } from "../../../features/feed";
import { MoodForm, ProofPicker } from "../../../features/tasks";
import { Button, c, layout } from "../../../ui/kit";
import { Screen } from "../../../ui/shell";
import { Shortcuts } from "../../../ui/shortcuts";

export default function Page() {
  const feed = useFeed("filter=timeline");
  const [form, setForm] = useState<"proof" | "check-in" | null>(null);
  return (
    <Screen root="feed" list={feedList(feed)}>
      {Platform.OS === "ios" ? (
        <Shortcuts
          items={[
            {
              label: "Post proof",
              icon: Camera,
              primary: true,
              onPress: () => setForm("proof"),
            },
            {
              label: "Check in",
              icon: Smile,
              color: c.amber,
              onPress: () => setForm("check-in"),
            },
            ...(timelapseSupported
              ? [
                  {
                    label: "Timelapse",
                    icon: Timer,
                    onPress: () =>
                      router.navigate("/timelapse/record" as never),
                  },
                ]
              : []),
          ]}
        />
      ) : (
        <View style={layout.row}>
          <View style={layout.flex}>
            <Button
              full
              icon={Smile}
              kind="primary"
              label="Check in"
              onPress={() => setForm("check-in")}
            />
          </View>
        </View>
      )}
      {form === "check-in" && <MoodForm close={() => setForm(null)} />}
      {form === "proof" && <ProofPicker close={() => setForm(null)} />}
    </Screen>
  );
}
