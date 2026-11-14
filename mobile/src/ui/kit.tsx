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
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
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
  bg: "#101114",
  card: "#191b20",
  raised: "#24262d",
  edge: "#30323b",
  line: "#35313a",
  text: "#fbf7f9",
  muted: "#b3b3bf",
  quiet: "#9696a5",
  pink: "#f5b5cd",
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
const Appearance = createContext({ accent: c.pink, reduceMotion: true });
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const { boot } = useApp();
  const name = boot?.viewer?.primaryColor;
  const [hue, setHue] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (name !== "rainbow" || reduceMotion) return;
    const timer = setInterval(() => setHue((value) => (value + 3) % 360), 100);
    return () => clearInterval(timer);
  }, [name, reduceMotion]);
  const accent =
    name === "rainbow"
      ? `hsl(${hue}, 70%, 76%)`
      : name
        ? (swatches[name] ?? c.pink)
        : c.pink;
  return (
    <Appearance.Provider value={{ accent, reduceMotion }}>
      {children}
    </Appearance.Provider>
  );
}
export function useAccent() {
  return useContext(Appearance).accent;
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
function fontFamily(weight: TextStyle["fontWeight"] = "400") {
  const faces: Record<string, string> = {
    "400": "Geist_400Regular",
    "500": "Geist_500Medium",
    "600": "Geist_600SemiBold",
    "700": "Geist_700Bold",
    "800": "Geist_700Bold",
    "900": "Geist_700Bold",
    bold: "Geist_700Bold",
  };
  const face = faces[weight] ?? "Geist_400Regular";
  return Platform.OS === "web"
    ? `${face}, -apple-system, BlinkMacSystemFont, sans-serif`
    : face;
}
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
          fontFamily: fontFamily(weight),
          letterSpacing: size > 28 ? -1.3 : size > 20 ? -0.65 : -0.15,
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
        fontFamily: fontFamily("600"),
        flexShrink: 1,
        letterSpacing: 1.6,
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
        <Image
          source={require("../../assets/icon.png")}
          accessibilityIgnoresInvertColors
          style={{ width: 31, height: 31, borderRadius: 10 }}
        />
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
  interactive = false,
}: {
  children: ReactNode;
  style?: ViewStyle;
  interactive?: boolean;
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
    <GlassView
      colorScheme="dark"
      glassEffectStyle="regular"
      isInteractive={interactive}
      style={style}
    >
      {children}
    </GlassView>
  ) : (
    <View
      style={[
        {
          backgroundColor:
            Platform.OS === "web" ? "rgba(35,37,45,0.78)" : "#262830",
          borderColor: "rgba(255,255,255,0.16)",
          borderWidth: 1,
        },
        Platform.OS === "web"
          ? ({
              backdropFilter: "blur(28px) saturate(1.5)",
              boxShadow: "0 12px 48px #0005, inset 0 1px 0 #ffffff10",
            } as ViewStyle)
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
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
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
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        minHeight: compact ? 40 : 48,
        opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
        borderRadius: 24,
        paddingHorizontal: compact ? 14 : 20,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 7,
        backgroundColor: primary
          ? accent
          : kind === "plain"
            ? "transparent"
            : hovered || selected
              ? "#36343f"
              : c.raised,
        borderWidth: 1,
        borderColor:
          focused || selected
            ? accent
            : primary
              ? "transparent"
              : kind === "plain"
                ? "transparent"
                : c.edge,
        transform: [{ scale: pressed ? 0.98 : 1 }],
        ...(Platform.OS === "web" && focused
          ? {
              outlineStyle: "solid",
              outlineWidth: 2,
              outlineOffset: 4,
              outlineColor: accent,
            }
          : {}),
      })}
    >
      {Icon && <Icon size={compact ? 15 : 18} color={fg} />}
      <T
        size={compact ? 13 : 14}
        weight="600"
        color={selected && !primary ? accent : fg}
      >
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
    <Glass
      interactive
      style={{ width: 44, height: 44, borderRadius: 22, overflow: "hidden" }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => ({
          width: 44,
          height: 44,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: 24,
          opacity: pressed ? 0.65 : 1,
        })}
      >
        <Icon color={c.text} size={19} />
      </Pressable>
    </Glass>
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
          padding: 20,
          gap: 16,
          backgroundColor: c.card,
          borderColor: c.edge,
          borderWidth: 1,
          borderRadius: 24,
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
  const style = { ...layout.row, minHeight: 52, paddingVertical: 5 };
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
  const { fontScale } = useWindowDimensions();
  return (
    <View
      style={[
        layout.row,
        {
          justifyContent: "space-between",
          flexWrap: "wrap",
          flexDirection: fontScale > 1.35 ? "column" : "row",
          alignItems: fontScale > 1.35 ? "flex-start" : "center",
        },
      ]}
    >
      <View
        style={
          fontScale > 1.35
            ? { width: "100%" }
            : [layout.flex, { flexBasis: 180, minWidth: 180 }]
        }
      >
        <T size={32} weight="600">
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
        <T size={18} weight="600">
          {title}
        </T>
        {action}
      </View>
      {children}
    </View>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false);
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
        onFocus={(event) => {
          setFocused(true);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          props.onBlur?.(event);
        }}
        style={[
          {
            borderRadius: 14,
            borderWidth: 1,
            borderColor: focused ? c.pink : c.edge,
            backgroundColor: "#121418",
            color: c.text,
            paddingHorizontal: 13,
            paddingVertical: 11,
            minHeight: props.multiline ? 112 : 50,
            fontSize: 16,
            fontFamily: fontFamily(),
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
  const { reduceMotion } = useContext(Appearance);
  const previousFocus = useRef(
    Platform.OS === "web"
      ? (document.activeElement as HTMLElement | null)
      : null,
  );
  useEffect(
    () => () => {
      if (Platform.OS === "web")
        requestAnimationFrame(() => previousFocus.current?.focus());
    },
    [],
  );
  return (
    <Modal
      transparent
      animationType={Platform.OS === "web" || reduceMotion ? "none" : "slide"}
      visible
      onRequestClose={close}
      statusBarTranslucent
    >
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
          accessibilityLabel={title}
          style={{
            backgroundColor: c.card,
            borderWidth: 1,
            borderColor: c.edge,
            borderRadius: 28,
            borderBottomLeftRadius: width >= 700 ? 28 : 0,
            borderBottomRightRadius: width >= 700 ? 28 : 0,
            width: width >= 700 ? "90%" : "100%",
            maxWidth: 560,
            maxHeight: "90%",
            padding: 24,
            paddingBottom: Math.max(22, inset.bottom),
          }}
        >
          {width < 700 && (
            <View
              style={{
                alignSelf: "center",
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: "#636471",
                marginBottom: 20,
              }}
            />
          )}
          <View
            style={[
              layout.row,
              { justifyContent: "space-between", marginBottom: 16 },
            ]}
          >
            <T size={22} weight="700" style={layout.flex}>
              {title}
            </T>
            <IconButton icon={X} label="Close" onPress={close} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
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
