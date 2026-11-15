import { View } from "react-native";
import { Button, c, replace, T } from "../ui/kit";

export default function NotFound() {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.bg,
        justifyContent: "center",
        alignItems: "center",
        gap: 16,
        padding: 24,
      }}
    >
      <T size={22} weight="600">
        Page not found
      </T>
      <Button label="Go to Today" kind="primary" onPress={() => replace("/")} />
    </View>
  );
}
