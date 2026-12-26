import type { LucideIcon } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";
import { alpha, c, radius, T, useAccent } from "./kit";

export type Shortcut = {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  color?: string;
  primary?: boolean;
};

export function Shortcuts({ items }: { items: Shortcut[] }) {
  const accent = useAccent();
  const { width, fontScale } = useWindowDimensions();
  // Leave room for "Screen time" and "Timelapses" at larger text sizes.
  const available = (width - 36) / fontScale;
  const paired = items.length === 4 && available < 384;
  const stacked = available < 250;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map(({ label, onPress, icon: Icon, color = accent, primary }) => (
        <Pressable
          key={label}
          accessibilityLabel={label}
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => ({
            flexGrow: 1,
            flexBasis: stacked ? "100%" : paired ? "46%" : 0,
            minWidth: 0,
            minHeight: 48,
            flexDirection: stacked || paired ? "row" : "column",
            alignItems: "center",
            justifyContent: "flex-start",
            backgroundColor: primary ? accent : c.card,
            borderRadius: radius.control,
            borderCurve: "continuous",
            gap: stacked || paired ? 10 : 6,
            paddingHorizontal: stacked || paired ? 14 : 4,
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
            style={{
              flexShrink: 1,
              textAlign: stacked || paired ? "left" : "center",
            }}
          >
            {label}
          </T>
        </Pressable>
      ))}
    </View>
  );
}
