import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { router, useNavigation } from "expo-router";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
  X,
} from "lucide-react-native";
import {
  Children,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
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
  Switch,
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

// Neutral surfaces with a single accent, matching the original web palette.
export const c = {
  bg: "#111113",
  sidebar: "#141416",
  card: "#19191c",
  popover: "#202023",
  subtle: "#232326",
  raised: "#27272a",
  hover: "#2f2f33",
  edge: "#303034",
  line: "#303034",
  input: "#3f3f45",
  text: "#ededee",
  muted: "#a1a1aa",
  quiet: "#85858f",
  onAccent: "#171719",
  pink: "#f5a0ce",
  mint: "#6ed6a0",
  amber: "#edc27c",
  danger: "#f08080",
};
const ios = Platform.OS === "ios";
/** Real Liquid Glass needs iOS 26. Older systems get translucent surfaces. */
export const glass = ios && isLiquidGlassAvailable();
export const radius = ios
  ? { control: 22, chip: 10, card: 26, sheet: 34 }
  : { control: 8, chip: 6, card: 14, sheet: 18 };
/** A Liquid Glass surface, or a translucent stand-in where glass is unavailable. */
export function Glass({
  children,
  style,
  tint,
  interactive = false,
  clear = false,
}: {
  children?: ReactNode;
  style?: ViewStyle | (ViewStyle | false | null | undefined)[];
  tint?: string;
  interactive?: boolean;
  clear?: boolean;
}) {
  return glass ? (
    <GlassView
      glassEffectStyle={clear ? "clear" : "regular"}
      colorScheme="dark"
      tintColor={tint}
      isInteractive={interactive}
      style={style}
    >
      {children}
    </GlassView>
  ) : (
    <View
      style={[
        {
          backgroundColor: tint ?? "rgba(255,255,255,0.07)",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: "rgba(255,255,255,0.14)",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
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
const rainbow = Object.entries(swatches)
  .filter(([name]) => name !== "neutral" && name !== "rainbow")
  .map(([, color]) => color);
const channels = (hex: string) =>
  [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
/** Blends `amount` of one hex color over another. */
export function mix(color: string, base: string, amount: number) {
  const from = channels(base);
  return `#${channels(color)
    .map((value, index) =>
      Math.round(from[index] + (value - from[index]) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
export const alpha = (hex: string, opacity: number) =>
  `rgba(${channels(hex).join(",")},${opacity})`;

const Appearance = createContext({
  accent: c.pink,
  soft: mix(c.pink, c.card, 0.15),
  reduceMotion: true,
});
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const { boot } = useApp();
  const name = boot?.viewer?.primaryColor;
  const [phase, setPhase] = useState(0);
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
    // Six seconds between neighboring hues, as on the web.
    const timer = setInterval(
      () => setPhase((Date.now() / 6000) % rainbow.length),
      250,
    );
    return () => clearInterval(timer);
  }, [name, reduceMotion]);
  const accent =
    name === "rainbow"
      ? mix(
          rainbow[(Math.floor(phase) + 1) % rainbow.length],
          rainbow[Math.floor(phase)],
          phase % 1,
        )
      : name
        ? (swatches[name] ?? c.pink)
        : c.pink;
  const soft = name === "neutral" ? "#2a2a2e" : mix(accent, c.card, 0.15);
  return (
    <Appearance.Provider value={{ accent, soft, reduceMotion }}>
      {children}
    </Appearance.Provider>
  );
}
export function useAccent() {
  return useContext(Appearance).accent;
}
export function useTheme() {
  return useContext(Appearance);
}
/** Touch layouts get 44pt targets; pointer layouts use the denser web sizes. */
export function useTouch() {
  const { width } = useWindowDimensions();
  return Platform.OS !== "web" || width < 768;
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
  if (ios) return undefined;
  const face = faces[weight] ?? "Geist_400Regular";
  return Platform.OS === "web"
    ? `${face}, -apple-system, BlinkMacSystemFont, sans-serif`
    : face;
}
const focusRing = (focused: boolean, color: string) =>
  Platform.OS === "web" && focused
    ? ({
        outlineStyle: "solid",
        outlineWidth: 2,
        outlineOffset: 2,
        outlineColor: color,
      } as ViewStyle)
    : null;
export function T({
  children,
  size = 14,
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
          lineHeight: Math.round(size * (size >= 24 ? 1.15 : 1.45)),
          color,
          fontWeight: weight,
          fontFamily: fontFamily(weight),
          letterSpacing:
            size * (size >= 24 ? -0.035 : size >= 16 ? -0.02 : -0.011),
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
        lineHeight: 16,
        fontWeight: "600",
        fontFamily: fontFamily("600"),
        flexShrink: 1,
        letterSpacing: 0.9,
        color,
        textTransform: "uppercase",
      }}
    >
      {children}
    </Text>
  );
}
export function Brand({ compact = false }: { compact?: boolean }) {
  const accent = useAccent();
  return (
    <View style={layout.row} accessibilityLabel="Pickle Balls">
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 9,
          backgroundColor: accent,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontSize: 22,
            lineHeight: 26,
            fontWeight: "800",
            fontFamily: fontFamily("700"),
            color: c.onAccent,
            marginTop: -3,
          }}
        >
          p.
        </Text>
      </View>
      {!compact && (
        <T weight="600" size={17} style={{ letterSpacing: -0.7 }}>
          pickle balls
        </T>
      )}
    </View>
  );
}
export function Avatar({
  person,
  size = 36,
}: {
  person: { image: string | null; initials: string };
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  return person.image && !failed ? (
    <Image
      source={{ uri: person.image }}
      onError={() => setFailed(true)}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.raised,
      }}
    />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.raised,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T color={c.muted} weight="500" size={Math.max(10, size / 2.8)}>
        {person.initials}
      </T>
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
  full = false,
}: {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  kind?: "primary" | "secondary" | "outline" | "plain" | "danger";
  disabled?: boolean;
  compact?: boolean;
  selected?: boolean;
  full?: boolean;
}) {
  const { accent, soft } = useTheme();
  const touch = useTouch();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const primary = kind === "primary";
  const fg = primary
    ? c.onAccent
    : selected
      ? accent
      : kind === "danger"
        ? c.danger
        : c.text;
  const background = primary
    ? hovered
      ? mix(accent, c.bg, 0.9)
      : accent
    : selected
      ? soft
      : kind === "danger"
        ? alpha(c.danger, hovered ? 0.24 : 0.16)
        : kind === "secondary"
          ? hovered
            ? c.hover
            : c.raised
          : hovered
            ? c.subtle
            : "transparent";
  if (ios && kind !== "plain")
    return (
      <Glass
        interactive={!disabled}
        tint={
          primary
            ? accent
            : selected
              ? alpha(accent, 0.3)
              : kind === "danger"
                ? alpha(c.danger, 0.22)
                : undefined
        }
        style={{
          alignSelf: full ? "stretch" : "flex-start",
          maxWidth: "100%",
          borderRadius: 999,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled, selected }}
          disabled={disabled}
          onPress={onPress}
          hitSlop={compact ? 4 : undefined}
          style={({ pressed }) => ({
            minHeight: compact ? 36 : 48,
            paddingHorizontal: compact ? 14 : 20,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            opacity: pressed ? 0.75 : 1,
          })}
        >
          {Icon && <Icon size={compact ? 14 : 17} color={fg} />}
          <T
            size={compact ? 13 : 16}
            weight="600"
            color={fg}
            style={{ flexShrink: 1 }}
          >
            {label}
          </T>
        </Pressable>
      </Glass>
    );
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
      hitSlop={compact && touch ? 4 : undefined}
      style={({ pressed }) => [
        {
          alignSelf: full ? "stretch" : "flex-start",
          maxWidth: "100%",
          minHeight: compact ? (touch ? 36 : 32) : touch ? 44 : 36,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
          borderRadius: radius.control,
          paddingHorizontal: compact ? 10 : touch ? 16 : 12,
          paddingVertical: 6,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          backgroundColor: background,
          borderWidth: 1,
          borderColor:
            kind === "outline" && !selected ? c.input : "transparent",
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
        focusRing(focused, accent),
      ]}
    >
      {Icon && <Icon size={compact ? 14 : 16} color={fg} />}
      <T
        size={compact ? 13 : 14}
        weight="500"
        color={fg}
        style={{ flexShrink: 1 }}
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
  color = c.text,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  color?: string;
}) {
  const accent = useAccent();
  const touch = useTouch();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const size = touch ? 44 : 36;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: radius.control,
          backgroundColor: hovered || pressed ? c.subtle : "transparent",
        },
        focusRing(focused, accent),
      ]}
    >
      <Icon color={color} size={18} />
    </Pressable>
  );
}
export function Badge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger" | "outline";
}) {
  const { accent, soft } = useTheme();
  const colors = {
    neutral: [c.raised, c.text],
    accent: [soft, accent],
    success: [alpha(c.mint, 0.14), c.mint],
    warning: [alpha(c.amber, 0.14), c.amber],
    danger: [alpha(c.danger, 0.16), c.danger],
    outline: ["transparent", c.text],
  }[tone];
  return (
    <View
      style={{
        alignSelf: "flex-start",
        minHeight: 22,
        justifyContent: "center",
        paddingHorizontal: 7,
        borderRadius: radius.chip,
        borderWidth: 1,
        borderColor: tone === "outline" ? c.input : "transparent",
        backgroundColor: colors[0],
      }}
    >
      <T size={12} weight="500" color={colors[1]}>
        {label}
      </T>
    </View>
  );
}
export function Divider() {
  return <View style={{ height: 1, backgroundColor: c.edge }} />;
}
/**
 * A bordered surface. `title` adds a header row, and `list` lays children out
 * as full-width rows separated by hairlines.
 */
export function Card({
  children,
  style,
  title,
  detail,
  action,
  list = false,
  prominent = false,
}: {
  children?: ReactNode;
  style?: ViewStyle;
  title?: string;
  detail?: string;
  action?: ReactNode;
  list?: boolean;
  prominent?: boolean;
}) {
  const touch = useTouch();
  const pad = touch ? 16 : 18;
  const rows = list ? Children.toArray(children) : [];
  const Surface = ios ? Glass : View;
  return (
    <Surface
      style={[
        ios
          ? { borderRadius: radius.card, overflow: "hidden" }
          : {
              backgroundColor: c.card,
              borderColor: c.edge,
              borderWidth: 1,
              borderRadius: radius.card,
              overflow: "hidden",
            },
        style,
      ]}
    >
      {title && (
        <View
          style={[
            layout.row,
            {
              flexWrap: "wrap",
              justifyContent: "space-between",
              paddingHorizontal: pad,
              paddingVertical: prominent ? pad : 14,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: c.line,
            },
          ]}
        >
          <View style={[layout.flex, { flexBasis: 150, gap: 2 }]}>
            <T size={prominent ? 17 : 14} weight="600">
              {title}
            </T>
            {!!detail && (
              <T size={13} color={c.muted}>
                {detail}
              </T>
            )}
          </View>
          {action}
        </View>
      )}
      {list ? (
        rows.map((row, index) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are static per render
            key={index}
            style={{
              paddingHorizontal: pad,
              borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
              borderTopColor: c.line,
            }}
          >
            {row}
          </View>
        ))
      ) : (
        <View style={{ padding: pad, gap: 14 }}>{children}</View>
      )}
    </Surface>
  );
}
export function Row({
  title,
  detail,
  onPress,
  icon: Icon,
  color,
  right,
  left,
  danger = false,
}: {
  title: string;
  detail?: string | null;
  onPress?: () => void;
  icon?: LucideIcon;
  color?: string;
  right?: ReactNode;
  left?: ReactNode;
  danger?: boolean;
}) {
  const { accent, soft } = useTheme();
  const tone = danger ? c.danger : (color ?? accent);
  const body = (
    <>
      {left}
      {Icon && (
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 9,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: tone === accent ? soft : alpha(tone, 0.14),
          }}
        >
          <Icon size={16} color={tone} />
        </View>
      )}
      <View style={layout.flex}>
        <T weight="500" color={danger ? c.danger : c.text}>
          {title}
        </T>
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
  const style = { ...layout.row, gap: 12, minHeight: 52, paddingVertical: 10 };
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
  eyebrow,
  action,
}: {
  title: string;
  detail?: string;
  eyebrow?: string;
  action?: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const navigation = useNavigation();
  // The native navigation bar owns the title on iOS.
  useLayoutEffect(() => {
    if (ios) navigation.setOptions({ title });
  }, [navigation, title]);
  if (ios)
    return eyebrow || detail || action ? (
      <View style={[layout.row, { gap: 16, justifyContent: "space-between" }]}>
        <View style={[layout.flex, { gap: 4 }]}>
          {eyebrow && <Kicker>{eyebrow}</Kicker>}
          {detail && (
            <T size={15} color={c.muted}>
              {detail}
            </T>
          )}
        </View>
        {action}
      </View>
    ) : null;
  return (
    <View
      style={[
        layout.row,
        {
          gap: 16,
          justifyContent: "space-between",
          flexWrap: "wrap",
          paddingBottom: 20,
          borderBottomWidth: 1,
          borderBottomColor: c.edge,
        },
      ]}
    >
      <View style={[layout.flex, { flexBasis: 140, gap: 6 }]}>
        {eyebrow && <Kicker>{eyebrow}</Kicker>}
        <T size={width >= 768 ? 34 : 28} weight="600">
          {title}
        </T>
        {detail && (
          <T color={c.muted} style={{ maxWidth: 560 }}>
            {detail}
          </T>
        )}
      </View>
      {action}
    </View>
  );
}
export function Section({
  title,
  detail,
  children,
  action,
}: {
  title: string;
  detail?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <View style={{ gap: 12 }}>
      <View
        style={[
          layout.row,
          { justifyContent: "space-between", alignItems: "flex-end" },
        ]}
      >
        <View style={[layout.flex, { gap: 2 }]}>
          <T size={16} weight="600">
            {title}
          </T>
          {detail && (
            <T size={13} color={c.muted}>
              {detail}
            </T>
          )}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}
export function Empty({
  icon: Icon,
  title,
  detail,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <View
      style={{
        alignItems: "center",
        gap: 10,
        paddingVertical: 36,
        paddingHorizontal: 20,
        borderRadius: radius.card,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: c.edge,
      }}
    >
      {Icon && (
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 10,
            backgroundColor: c.raised,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon size={18} color={c.text} />
        </View>
      )}
      <T size={15} weight="500" style={{ textAlign: "center" }}>
        {title}
      </T>
      {detail && (
        <T size={13} color={c.muted} style={{ textAlign: "center" }}>
          {detail}
        </T>
      )}
      {action && <View style={{ marginTop: 4 }}>{action}</View>}
    </View>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const accent = useAccent();
  const touch = useTouch();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T size={13} weight="500">
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.quiet}
        selectionColor={accent}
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
            borderRadius: radius.control,
            borderWidth: 1,
            borderColor: focused ? accent : c.input,
            backgroundColor: c.bg,
            color: c.text,
            paddingHorizontal: 12,
            paddingVertical: props.multiline ? 10 : 8,
            minHeight: props.multiline ? 96 : touch ? 44 : 38,
            // Sixteen points keeps iOS from zooming the page on focus.
            fontSize: touch ? 16 : 14,
            fontFamily: fontFamily(),
            textAlignVertical: props.multiline ? "top" : "center",
          },
          Platform.OS === "web"
            ? ({
                outlineStyle: "solid",
                outlineWidth: focused ? 3 : 0,
                outlineColor: alpha(accent, 0.3),
              } as TextStyle)
            : null,
          props.style,
        ]}
      />
    </View>
  );
}
export function Toggle({
  value,
  onValueChange,
  disabled,
  label,
}: {
  value?: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  const accent = useAccent();
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
      trackColor={{ true: accent, false: c.input }}
      thumbColor={Platform.OS === "android" ? c.text : undefined}
      ios_backgroundColor={c.input}
      {...(Platform.OS === "web"
        ? ({ thumbColor: c.text, activeThumbColor: "#ffffff" } as object)
        : {})}
    />
  );
}
export function Notice({ message }: { message?: string }) {
  return message ? (
    <View
      accessibilityRole="alert"
      style={[
        layout.row,
        {
          alignItems: "flex-start",
          paddingHorizontal: 12,
          paddingVertical: 10,
          backgroundColor: alpha(c.danger, 0.1),
          borderWidth: 1,
          borderColor: alpha(c.danger, 0.35),
          borderRadius: radius.control,
        },
      ]}
    >
      <AlertCircle size={16} color={c.danger} style={{ marginTop: 2 }} />
      <T style={layout.flex} size={13} color={c.danger}>
        {message}
      </T>
    </View>
  ) : null;
}
export function Loading({ error }: { error?: string }) {
  const { refresh, reload } = useApp();
  const accent = useAccent();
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
      color={accent}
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
  const dialog = width >= 700;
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
          justifyContent: dialog ? "center" : "flex-end",
          alignItems: "center",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={close}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: "rgba(0,0,0,.6)" },
          ]}
        />
        <View
          accessibilityViewIsModal
          accessibilityLabel={title}
          style={{
            backgroundColor: c.card,
            borderWidth: 1,
            borderColor: c.edge,
            borderRadius: dialog ? radius.card : radius.sheet,
            borderBottomLeftRadius: dialog ? radius.card : 0,
            borderBottomRightRadius: dialog ? radius.card : 0,
            borderBottomWidth: dialog ? 1 : 0,
            width: dialog ? "90%" : "100%",
            maxWidth: 520,
            maxHeight: "90%",
          }}
        >
          {!dialog && (
            <View
              style={{
                alignSelf: "center",
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: c.input,
                marginTop: 8,
              }}
            />
          )}
          <View
            style={[
              layout.row,
              {
                justifyContent: "space-between",
                paddingLeft: 20,
                paddingRight: 10,
                paddingTop: dialog ? 12 : 6,
                paddingBottom: 6,
              },
            ]}
          >
            <T size={18} weight="600" style={layout.flex}>
              {title}
            </T>
            <IconButton icon={X} label="Close" onPress={close} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{
              gap: 16,
              paddingHorizontal: 20,
              paddingTop: 8,
              paddingBottom: Math.max(20, inset.bottom),
            }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
type Option<V> = { value: V; label: string; icon?: LucideIcon };
/** A compact either-or control for forms. */
export function Segmented<V extends string>({
  options,
  value,
  onChange,
}: {
  options: Option<V>[];
  value: V;
  onChange: (value: V) => void;
}) {
  const touch = useTouch();
  const Track = ios ? Glass : View;
  return (
    <Track
      style={{
        flexDirection: "row",
        gap: 3,
        padding: 3,
        borderRadius: radius.control + 2,
        ...(ios ? null : { backgroundColor: c.subtle }),
      }}
    >
      {options.map(({ value: item, label, icon: Icon }) => {
        const on = item === value;
        return (
          <Pressable
            key={item}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(item)}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: "row",
              gap: 6,
              minHeight: touch ? 38 : 30,
              paddingHorizontal: 8,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.control - 1,
              backgroundColor: on
                ? ios
                  ? "rgba(255,255,255,0.16)"
                  : c.bg
                : "transparent",
              borderWidth: ios ? 0 : 1,
              borderColor: on ? c.edge : "transparent",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {Icon && <Icon size={14} color={on ? c.text : c.muted} />}
            <T
              size={13}
              weight="500"
              lines={1}
              color={on ? c.text : c.muted}
              style={{ flexShrink: 1 }}
            >
              {label}
            </T>
          </Pressable>
        );
      })}
    </Track>
  );
}
/** Underlined view tabs, used for sections of a page. */
export function Tabs<V extends string>({
  options,
  value,
  onChange,
  fill = false,
}: {
  options: Option<V>[];
  value: V | null;
  onChange: (value: V) => void;
  fill?: boolean;
}) {
  const accent = useAccent();
  if (ios)
    return (
      <Segmented
        options={options}
        value={value as V}
        onChange={onChange}
      />
    );
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        borderBottomWidth: 1,
        borderBottomColor: c.edge,
      }}
    >
      {options.map(({ value: item, label }) => {
        const on = item === value;
        return (
          <Pressable
            key={item}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(item)}
            style={{
              flex: fill ? 1 : undefined,
              minHeight: 44,
              paddingHorizontal: fill ? 4 : 14,
              alignItems: "center",
              justifyContent: "center",
              borderBottomWidth: 2,
              borderBottomColor: on ? accent : "transparent",
              marginBottom: -1,
            }}
          >
            <T size={13} weight="500" lines={1} color={on ? accent : c.muted}>
              {label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function Days({
  value,
  onChange,
}: {
  value: number[];
  onChange: (days: number[]) => void;
}) {
  const accent = useAccent();
  const touch = useTouch();
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      {[1, 2, 3, 4, 5, 6, 0].map((day) => {
        const on = value.includes(day);
        return (
          <Pressable
            key={day}
            accessibilityRole="checkbox"
            accessibilityLabel={dayNames[day]}
            accessibilityState={{ checked: on }}
            onPress={() =>
              onChange(on ? value.filter((v) => v !== day) : [...value, day])
            }
            style={({ pressed }) => ({
              flex: 1,
              minHeight: touch ? 44 : 36,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.control,
              borderWidth: 1,
              borderColor: on ? accent : c.input,
              backgroundColor: on ? accent : "transparent",
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <T size={12} weight="500" color={on ? c.onAccent : c.muted}>
              {dayNames[day]}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
export const go = (path: string) => router.push(path as never);
export const replace = (path: string) => router.replace(path as never);
export function Stepper({
  label,
  previous,
  next,
  previousLabel = "Previous",
  nextLabel = "Next",
  nextDisabled = false,
  disabled = false,
}: {
  label: string;
  previous: () => void;
  next: () => void;
  previousLabel?: string;
  nextLabel?: string;
  nextDisabled?: boolean;
  disabled?: boolean;
}) {
  const arrow = (
    Icon: LucideIcon,
    name: string,
    press: () => void,
    off: boolean,
  ) => (
    <View
      style={{ opacity: off ? 0.4 : 1 }}
      pointerEvents={off ? "none" : "auto"}
    >
      <IconButton icon={Icon} label={name} onPress={press} />
    </View>
  );
  return (
    <View
      style={[
        layout.row,
        {
          alignSelf: "flex-start",
          gap: 2,
          borderWidth: 1,
          borderColor: c.edge,
          borderRadius: radius.control + 2,
          backgroundColor: c.card,
        },
      ]}
    >
      {arrow(ChevronLeft, previousLabel, previous, disabled)}
      <T
        weight="500"
        style={{
          minWidth: 56,
          paddingHorizontal: 6,
          textAlign: "center",
          fontVariant: ["tabular-nums"],
        }}
      >
        {label}
      </T>
      {arrow(ChevronRight, nextLabel, next, disabled || nextDisabled)}
    </View>
  );
}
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
    <Stepper
      label={new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })}
      previous={() => shift(-step)}
      next={() => shift(step)}
      nextDisabled={value >= latest}
    />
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
      {done && <Check size={13} color={c.bg} strokeWidth={3} />}
    </View>
  );
}
