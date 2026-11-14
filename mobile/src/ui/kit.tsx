import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { router } from "expo-router";
import {
  AlertCircle,
  Check,
  ChevronRight,
  type LucideIcon,
  X,
} from "lucide-react-native";
import { type ReactNode, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "../data/state";
export const c = {
  bg: "#101013",
  card: "#1a191e",
  raised: "#242228",
  edge: "#343139",
  line: "#35313a",
  text: "#fbf7f9",
  muted: "#b1a9b2",
  quiet: "#918994",
  pink: "#f5a4c3",
  berry: "#572e40",
  mint: "#97d2b4",
  amber: "#eac18f",
  danger: "#ff9eac",
};
export const swatches: Record<string, string> = {
  neutral: c.text,
  pink: c.pink,
  fuchsia: "#e99af5",
  violet: "#c4afff",
  indigo: "#aaa2ff",
  blue: "#9cb9ff",
  cyan: "#79d7ef",
  teal: "#62d2c3",
  mint: "#75d4b0",
  green: "#8bd17c",
  lime: "#c3dc75",
  yellow: "#f2d675",
  amber: "#edc27c",
  orange: "#f5ad72",
  coral: "#ffa68f",
  red: "#f58e8e",
  rainbow: "#e99af5",
};
export function useAccent() {
  const { boot } = useApp();
  const name = boot?.viewer?.primaryColor;
  const [hue, setHue] = useState(0);
  useEffect(() => {
    if (name !== "rainbow") return;
    const timer = setInterval(() => setHue((value) => (value + 3) % 360), 100);
    return () => clearInterval(timer);
  }, [name]);
  if (name === "rainbow") return `hsl(${hue}, 70%, 76%)`;
  return name && name !== "neutral" ? (swatches[name] ?? c.pink) : c.pink;
}
export const layout = {
  row: { flexDirection: "row", alignItems: "center", gap: 10 } as ViewStyle,
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  } as ViewStyle,
  flex: { flex: 1, minWidth: 0 } as ViewStyle,
};
export function T({
  children,
  size = 15,
  color = c.text,
  weight = "400",
  style,
  lines,
}: {
  children: ReactNode;
  size?: number;
  color?: string;
  weight?: TextStyle["fontWeight"];
  style?: TextStyle;
  lines?: number;
}) {
  return (
    <Text
      numberOfLines={lines}
      style={[
        {
          fontSize: size,
          lineHeight: Math.round(size * 1.35),
          color,
          fontWeight: weight,
          letterSpacing: size > 22 ? -1.3 : -0.15,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Kicker({
  children,
  color = c.muted,
}: {
  children: ReactNode;
  color?: string;
}) {
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 1.65,
        color,
        textTransform: "uppercase",
      }}
    >
      {children}
    </Text>
  );
}
export function Brand() {
  return (
    <View style={layout.row}>
      <View
        style={{
          width: 31,
          height: 31,
          borderRadius: 10,
          backgroundColor: c.pink,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontSize: 26,
            lineHeight: 31,
            fontWeight: "900",
            color: "#341e29",
            marginTop: -5,
            letterSpacing: -2,
          }}
        >
          p.
        </Text>
      </View>
      <T weight="700" size={19}>
        Pickle Balls
      </T>
    </View>
  );
}
export function Glass({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReduce,
    );
    return () => sub.remove();
  }, []);
  return Platform.OS === "ios" &&
    !reduce &&
    isGlassEffectAPIAvailable() &&
    isLiquidGlassAvailable() ? (
    <GlassView colorScheme="dark" glassEffectStyle="regular" style={style}>
      {children}
    </GlassView>
  ) : (
    <View
      style={[
        {
          backgroundColor:
            Platform.OS === "web" ? "rgba(38,35,42,0.85)" : "#26232a",
          borderColor: "#51464f",
          borderWidth: 1,
        },
        Platform.OS === "web"
          ? ({ backdropFilter: "blur(24px) saturate(1.4)" } as ViewStyle)
          : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Button({
  label,
  onPress,
  icon: Icon,
  kind = "secondary",
  disabled = false,
  compact = false,
  selected,
}: {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  kind?: "primary" | "secondary" | "plain" | "danger";
  disabled?: boolean;
  compact?: boolean;
  selected?: boolean;
}) {
  const accent = useAccent();
  const primary = kind === "primary";
  const fg = primary
    ? "#25131d"
    : kind === "danger"
      ? c.danger
      : kind === "plain"
        ? accent
        : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        minHeight: compact ? 36 : 44,
        opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
        borderRadius: 24,
        paddingHorizontal: compact ? 12 : 17,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 7,
        backgroundColor: primary
          ? accent
          : kind === "plain"
            ? "transparent"
            : c.raised,
        borderWidth: kind === "secondary" || kind === "danger" ? 1 : 0,
        borderColor: c.edge,
      })}
    >
      {Icon && <Icon size={compact ? 15 : 18} color={fg} />}
      <T size={compact ? 13 : 15} weight="600" color={fg}>
        {label}
      </T>
    </Pressable>
  );
}
export function IconButton({
  icon: Icon,
  label,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 43,
        height: 43,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 24,
        backgroundColor: c.raised,
        borderWidth: 1,
        borderColor: c.edge,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Icon color={c.text} size={19} />
    </Pressable>
  );
}
export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[
        {
          padding: 18,
          gap: 13,
          backgroundColor: c.card,
          borderColor: c.edge,
          borderWidth: 1,
          borderRadius: 20,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Row({
  title,
  detail,
  onPress,
  icon: Icon,
  color = c.muted,
  right,
}: {
  title: string;
  detail?: string | null;
  onPress?: () => void;
  icon?: LucideIcon;
  color?: string;
  right?: ReactNode;
}) {
  const body = (
    <>
      {Icon && (
        <View
          style={{
            width: 37,
            height: 37,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.raised,
          }}
        >
          <Icon size={19} color={color} />
        </View>
      )}
      <View style={layout.flex}>
        <T weight="600">{title}</T>
        {!!detail && (
          <T size={13} color={c.muted}>
            {detail}
          </T>
        )}
      </View>
      {right}
      {onPress && <ChevronRight color={c.quiet} size={16} />}
    </>
  );
  const style = { ...layout.row, minHeight: 44, paddingVertical: 3 };
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [style, { opacity: pressed ? 0.65 : 1 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={style}>{body}</View>
  );
}
export function Heading({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <View style={[layout.row, { justifyContent: "space-between" }]}>
      <View style={layout.flex}>
        <T size={34} weight="700">
          {title}
        </T>
        {detail && <T color={c.muted}>{detail}</T>}
      </View>
      {action}
    </View>
  );
}
export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <View style={{ gap: 11 }}>
      <View style={[layout.row, { justifyContent: "space-between" }]}>
        <T size={20} weight="600">
          {title}
        </T>
        {action}
      </View>
      {children}
    </View>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T size={13} color={c.muted} weight="600">
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.quiet}
        selectionColor={c.pink}
        {...props}
        style={[
          {
            borderRadius: 12,
            borderWidth: 1,
            borderColor: c.edge,
            backgroundColor: c.bg,
            color: c.text,
            paddingHorizontal: 13,
            paddingVertical: 11,
            minHeight: 44,
            fontSize: 16,
            textAlignVertical: props.multiline ? "top" : "center",
          },
          props.style,
        ]}
      />
    </View>
  );
}
export function Notice({ message }: { message?: string }) {
  return message ? (
    <View
      accessibilityRole="alert"
      style={[
        layout.row,
        { padding: 12, backgroundColor: "#39232c", borderRadius: 12 },
      ]}
    >
      <AlertCircle size={18} color={c.danger} />
      <T style={layout.flex} size={14} color={c.danger}>
        {message}
      </T>
    </View>
  ) : null;
}
export function Loading({ error }: { error?: string }) {
  const { refresh, reload } = useApp();
  return error ? (
    <Card>
      <Notice message={error} />
      <Button
        label="Try again"
        onPress={() => {
          refresh();
          void reload();
        }}
      />
    </Card>
  ) : (
    <ActivityIndicator
      accessibilityLabel="Loading"
      color={c.pink}
      style={{ padding: 32 }}
    />
  );
}
export function Sheet({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const { width } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          justifyContent: width >= 700 ? "center" : "flex-end",
          alignItems: "center",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={close}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: "rgba(0,0,0,.65)" },
          ]}
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: c.card,
            borderWidth: 1,
            borderColor: c.edge,
            borderRadius: 24,
            width: "100%",
            maxWidth: 520,
            maxHeight: "90%",
            padding: 22,
            paddingBottom: Math.max(22, inset.bottom),
          }}
        >
          <View
            style={[
              layout.row,
              { justifyContent: "space-between", marginBottom: 16 },
            ]}
          >
            <T size={22} weight="700">
              {title}
            </T>
            <IconButton icon={X} label="Close" onPress={close} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 15 }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function Days({
  value,
  onChange,
}: {
  value: number[];
  onChange: (days: number[]) => void;
}) {
  return (
    <View style={layout.wrap}>
      {[1, 2, 3, 4, 5, 6, 0].map((day) => {
        const on = value.includes(day);
        return (
          <Button
            key={day}
            compact
            label={["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]}
            kind={on ? "primary" : "secondary"}
            selected={on}
            onPress={() =>
              onChange(on ? value.filter((v) => v !== day) : [...value, day])
            }
          />
        );
      })}
    </View>
  );
}
export const go = (path: string) => router.push(path as never);
export const replace = (path: string) => router.replace(path as never);
export function DateStepper({
  value,
  change,
  latest,
  step = 1,
}: {
  value: string;
  change: (day: string) => void;
  latest: string;
  step?: number;
}) {
  const shift = (n: number) => {
    const d = new Date(`${value}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    change(d.toISOString().slice(0, 10));
  };
  return (
    <View style={layout.wrap}>
      <Button compact label="Previous" onPress={() => shift(-step)} />
      <T>{value}</T>
      <Button
        compact
        label="Next"
        disabled={value >= latest}
        onPress={() => shift(step)}
      />
    </View>
  );
}
export function Tick({ done }: { done: boolean }) {
  return (
    <View
      style={{
        borderColor: done ? c.mint : c.quiet,
        borderWidth: 1.5,
        width: 20,
        height: 20,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: done ? c.mint : "transparent",
      }}
    >
      {done && <Check size={13} color={c.bg} />}
    </View>
  );
}
