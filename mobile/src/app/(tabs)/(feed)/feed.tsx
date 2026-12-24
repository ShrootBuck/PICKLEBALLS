import { router } from "expo-router";
import { Smile, Timer } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { timelapseSupported } from "../../../data/timelapses";
import { feedList, useFeed } from "../../../features/feed";
import { MoodForm } from "../../../features/tasks";
import { Button, layout } from "../../../ui/kit";
import { Screen } from "../../../ui/shell";

export default function Page() {
  const feed = useFeed("filter=timeline");
  const [checkIn, setCheckIn] = useState(false);
  return (
    <Screen root="feed" list={feedList(feed)}>
      <View style={layout.row}>
        <View style={layout.flex}>
          <Button
            full
            icon={Smile}
            kind="primary"
            label="Check in"
            onPress={() => setCheckIn(true)}
          />
        </View>
        {timelapseSupported && (
          <View style={layout.flex}>
            <Button
              full
              icon={Timer}
              label="Timelapse"
              onPress={() => router.navigate("/timelapse/record" as never)}
            />
          </View>
        )}
      </View>
      {checkIn && <MoodForm close={() => setCheckIn(false)} />}
    </Screen>
  );
}
