import type { LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { alpha, c, T, useAccent } from "./kit";

export type Shortcut = {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  color?: string;
  primary?: boolean;
};

export function Shortcuts({ items }: { items: Shortcut[] }) {
  const accent = useAccent();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {items.map(({ label, onPress, icon: Icon, color = accent, primary }) => (
        <Pressable
          key={label}
          accessibilityLabel={label}
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: primary ? accent : c.card,
            borderRadius: 18,
            borderCurve: "continuous",
            gap: 6,
            paddingVertical: 12,
            opacity: pressed ? 0.72 : 1,
            borderColor: alpha(color, 0.08),
            borderWidth: 1,
          })}
        >
          <Icon
            size={21}
            color={primary ? c.onAccent : color}
            strokeWidth={2}
          />
          <T
            weight="600"
            size={13}
            color={primary ? c.onAccent : c.text}
            style={{ textAlign: "center" }}
          >
            {label}
          </T>
        </Pressable>
      ))}
    </View>
  );
}
