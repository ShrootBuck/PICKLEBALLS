import SegmentedControl from "@expo/ui/community/segmented-control";
import { router, useNavigation } from "expo-router";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
  X,
} from "lucide-react-native";
import {
  Children,
  type ComponentType,
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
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
import { formatDayShort, shiftDateKey } from "../../../lib/time";
import { useApp } from "../data/state";

export const c = {
  bg: "#100f15",
  sidebar: "#141319",
  card: "#1c1b23",
  popover: "#211f29",
  subtle: "#272630",
  raised: "#302e39",
  hover: "#393744",
  edge: "#35333f",
  line: "#32303c",
  input: "#4b4857",
  text: "#faf8fc",
  muted: "#b1aebb",
  quiet: "#93909e",
  onAccent: "#211422",
  pink: "#ffa7cf",
  mint: "#88dfbc",
  amber: "#ffc287",
  danger: "#ff939a",
};
const ios = Platform.OS === "ios";
export const radius = { control: 15, chip: 8, card: 21, sheet: 30 };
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
};
const rainbow = Object.entries(swatches)
  .filter(([name]) => name !== "neutral")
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
    // Six seconds per hue, as on the web. Stepping instead of blending keeps
    // the whole app from re-rendering several times a second.
    const step = () => setPhase(Math.floor(Date.now() / 6000) % rainbow.length);
    step();
    const timer = setInterval(step, 6000);
    return () => clearInterval(timer);
  }, [name, reduceMotion]);
  const accent =
    name === "rainbow"
      ? rainbow[phase]
      : name
        ? (swatches[name] ?? c.pink)
        : c.pink;
  const value = useMemo(
    () => ({
      accent,
      soft: name === "neutral" ? "#2a2a2e" : mix(accent, c.card, 0.15),
      reduceMotion,
    }),
    [accent, name, reduceMotion],
  );
  return <Appearance.Provider value={value}>{children}</Appearance.Provider>;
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
          letterSpacing: size * (size >= 24 ? -0.02 : size >= 16 ? -0.01 : 0),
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
        fontWeight: "500",
        fontFamily: fontFamily("500"),
        flexShrink: 1,
        color,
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
        <T weight="600" size={17} style={{ letterSpacing: -0.2 }}>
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
  const [failed, setFailed] = useState<string | null>(null);
  const initials = person.initials || "?";
  const hues = [
    c.pink,
    swatches.violet,
    swatches.blue,
    c.mint,
    c.amber,
    swatches.cyan,
  ];
  const tint = hues[initials.charCodeAt(0) % hues.length];
  return person.image && person.image !== failed ? (
    <Image
      source={{ uri: person.image }}
      onError={() => setFailed(person.image)}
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
        backgroundColor: mix(tint, c.card, 0.18),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T color={tint} weight="600" size={Math.max(10, size / 2.8)} lines={1}>
        {initials}
      </T>
    </View>
  );
}
/**
 * Content buttons are plain fills. Liquid Glass is kept for floating chrome
 * (bars, tab bar, sheets), where it reads best and costs the least.
 */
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
  const { accent } = useTheme();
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
        : kind === "plain"
          ? c.muted
          : c.text;
  const background = primary
    ? hovered
      ? mix(accent, c.bg, 0.9)
      : accent
    : selected
      ? alpha(accent, 0.2)
      : kind === "danger"
        ? alpha(c.danger, hovered ? 0.24 : 0.14)
        : kind === "secondary"
          ? hovered
            ? c.hover
            : ios
              ? "rgba(255,255,255,0.1)"
              : c.raised
          : hovered
            ? c.subtle
            : "transparent";
  const height = compact ? (touch ? 36 : 32) : touch ? 48 : 38;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      hitSlop={compact && touch ? { top: 4, bottom: 4 } : undefined}
      style={({ pressed }) => [
        {
          alignSelf: full ? "stretch" : "auto",
          maxWidth: "100%",
          minHeight: height,
          opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
          borderRadius: compact ? 12 : radius.control,
          borderCurve: "continuous",
          paddingHorizontal:
            kind === "plain" && compact ? 8 : compact ? 12 : touch ? 18 : 12,
          paddingVertical: 6,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          backgroundColor: background,
          borderWidth: kind === "outline" && !selected ? 1 : 0,
          borderColor: ios ? "rgba(255,255,255,0.16)" : c.input,
          transform: [{ scale: pressed && !compact ? 0.98 : 1 }],
        },
        focusRing(focused, accent),
      ]}
    >
      {Icon && <Icon size={compact ? 15 : 17} color={fg} />}
      <T
        size={compact || !touch ? 14 : 16}
        weight="600"
        color={fg}
        style={{ flexShrink: 1, textAlign: "center" }}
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
  disabled = false,
}: {
  disabled?: boolean;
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
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          opacity: disabled ? 0.4 : 1,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: size / 2,
          backgroundColor:
            !disabled && (hovered || pressed) ? c.subtle : "transparent",
        },
        focusRing(focused, accent),
      ]}
    >
      <Icon color={color} size={touch ? 20 : 18} />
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
        maxWidth: "100%",
        alignSelf: "center",
        minHeight: 24,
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
/** The resting surface for grouped content. */
export const surface: ViewStyle = {
  backgroundColor: c.card,
  borderRadius: radius.card,
  borderCurve: "continuous",
  overflow: "hidden",
};
/**
 * A grouped surface. `title` adds a header row, and `list` lays children out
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
  return (
    <View style={[surface, style]}>
      {title && (
        <View
          style={[
            layout.row,
            {
              flexWrap: "wrap",
              justifyContent: "space-between",
              paddingHorizontal: pad,
              paddingTop: prominent ? pad : 14,
              paddingBottom: list ? 4 : 0,
            },
          ]}
        >
          <View style={[layout.flex, { flexBasis: 150, gap: 2 }]}>
            <T size={prominent ? 17 : 16} weight="600">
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
            key={isValidElement(row) ? row.key : String(row)}
            style={{ paddingHorizontal: pad }}
          >
            {index > 0 && (
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: c.line,
                  marginLeft: 0,
                }}
              />
            )}
            {row}
          </View>
        ))
      ) : (
        <View style={{ padding: pad, paddingTop: title ? 12 : pad, gap: 14 }}>
          {children}
        </View>
      )}
    </View>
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
  chevron = true,
}: {
  title: string;
  detail?: string | null;
  onPress?: () => void;
  /** A Lucide icon, or a brand mark with the same size and color props. */
  icon?: ComponentType<{ size?: number | string; color?: string }>;
  color?: string;
  right?: ReactNode;
  left?: ReactNode;
  danger?: boolean;
  /** Pressable rows show a disclosure chevron unless this is false. */
  chevron?: boolean;
}) {
  const { accent, soft } = useTheme();
  const tone = danger ? c.danger : (color ?? accent);
  const lead = (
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
      <View style={[layout.flex, { gap: 1 }]}>
        <T size={16} weight="500" color={danger ? c.danger : c.text}>
          {title}
        </T>
        {!!detail && (
          <T size={13} color={c.muted}>
            {detail}
          </T>
        )}
      </View>
    </>
  );
  const body = (
    <>
      {lead}
      {right}
      {onPress && chevron && <ChevronRight color={c.quiet} size={16} />}
    </>
  );
  const style = { ...layout.row, gap: 12, minHeight: 52, paddingVertical: 10 };
  // A control in `right` must not sit inside the row's own button: screen
  // readers could not reach it, and the web cannot nest buttons. The row's
  // press area and that control become siblings in the same order instead.
  if (onPress && right)
    return (
      <View style={[layout.row, { gap: 12 }]}>
        <Pressable
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => [
            style,
            { flex: 1, opacity: pressed ? 0.6 : 1 },
          ]}
        >
          {lead}
        </Pressable>
        <View>{right}</View>
        {chevron && (
          <Pressable
            onPress={onPress}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={{ minHeight: 52, justifyContent: "center" }}
          >
            <ChevronRight color={c.quiet} size={16} />
          </Pressable>
        )}
      </View>
    );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [style, { opacity: pressed ? 0.6 : 1 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={style}>{body}</View>
  );
}
/**
 * The stack header shows the page title on every platform. This only
 * adds the supporting line and action, if any. `embedded` leaves the bar alone
 * for sections shown inside another page.
 */
export function Heading({
  title,
  detail,
  eyebrow,
  action,
  embedded = false,
}: {
  title: string;
  detail?: string;
  eyebrow?: string;
  action?: ReactNode;
  embedded?: boolean;
}) {
  const navigation = useNavigation();
  useLayoutEffect(() => {
    if (!embedded) navigation.setOptions({ title });
  }, [navigation, title, embedded]);
  if (!embedded && !eyebrow && !detail && !action) return null;
  return (
    <View style={[layout.wrap, { justifyContent: "space-between" }]}>
      {(eyebrow || embedded || detail) && (
        <View style={[layout.flex, { flexBasis: 140, gap: 4 }]}>
          {eyebrow && <Kicker>{eyebrow}</Kicker>}
          {embedded && (
            <T size={20} weight="700">
              {title}
            </T>
          )}
          {detail && (
            <T size={15} color={c.muted}>
              {detail}
            </T>
          )}
        </View>
      )}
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
    <View style={{ gap: 10 }}>
      <View
        style={[
          layout.row,
          {
            justifyContent: "space-between",
            flexWrap: "wrap",
            paddingHorizontal: 2,
          },
        ]}
      >
        <View style={[layout.flex, { flexBasis: 116, gap: 2 }]}>
          <T size={20} weight="700">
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
  const accent = useAccent();
  return (
    <View
      style={{
        alignItems: "center",
        gap: 8,
        paddingVertical: 32,
        paddingHorizontal: 20,
        ...(ios
          ? null
          : {
              borderRadius: radius.card,
              borderWidth: 1,
              borderStyle: "dashed",
              borderColor: c.edge,
            }),
      }}
    >
      {Icon && (
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: ios ? alpha(accent, 0.14) : c.raised,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 4,
          }}
        >
          <Icon size={22} color={ios ? accent : c.text} />
        </View>
      )}
      <T size={16} weight="600" style={{ textAlign: "center" }}>
        {title}
      </T>
      {detail && (
        <T size={14} color={c.muted} style={{ textAlign: "center" }}>
          {detail}
        </T>
      )}
      {action && <View style={{ marginTop: 8 }}>{action}</View>}
    </View>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const accent = useAccent();
  const touch = useTouch();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T size={14} weight="500" color={c.muted}>
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.quiet}
        selectionColor={accent}
        keyboardAppearance="dark"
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
            borderCurve: "continuous",
            borderWidth: 1,
            borderColor: focused
              ? accent
              : ios
                ? "rgba(255,255,255,0.08)"
                : c.input,
            backgroundColor: ios ? "rgba(255,255,255,0.07)" : c.bg,
            color: c.text,
            paddingHorizontal: ios ? 14 : 12,
            paddingVertical: props.multiline ? 12 : 8,
            minHeight: props.multiline ? 96 : touch ? 46 : 38,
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
          borderRadius: ios ? 14 : radius.control,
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
/** First-load placeholder. Later loads refresh quietly behind the content. */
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
/**
 * A sheet over the current page. On iOS it is the system page sheet, so it
 * swipes down to close and picks up the system look; elsewhere it is a
 * bottom drawer or centered dialog.
 */
export function Sheet({
  dismissible = true,
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  dismissible?: boolean;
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
  if (ios)
    return (
      <Modal
        visible
        animationType={reduceMotion ? "none" : "slide"}
        allowSwipeDismissal={dismissible}
        presentationStyle={dialog ? "formSheet" : "pageSheet"}
        onRequestClose={dismissible ? close : undefined}
      >
        <View
          accessibilityViewIsModal
          accessibilityLabel={title}
          style={{ flex: 1, backgroundColor: c.popover }}
        >
          <View
            style={[
              layout.row,
              {
                justifyContent: "space-between",
                paddingLeft: 20,
                paddingRight: 12,
                paddingTop: 14,
                paddingBottom: 4,
              },
            ]}
          >
            <T size={20} weight="600" style={layout.flex} lines={2}>
              {title}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              disabled={!dismissible}
              accessibilityState={{ disabled: !dismissible }}
              onPress={close}
              hitSlop={8}
              style={({ pressed }) => ({
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "rgba(255,255,255,0.1)",
                opacity: !dismissible ? 0.4 : pressed ? 0.6 : 1,
              })}
            >
              <X size={17} color={c.muted} strokeWidth={2.5} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{
              gap: 16,
              paddingHorizontal: 20,
              paddingTop: 12,
              paddingBottom: Math.max(28, inset.bottom + 12),
            }}
          >
            {children}
          </ScrollView>
        </View>
      </Modal>
    );
  return (
    <Modal
      transparent
      animationType={Platform.OS === "web" || reduceMotion ? "none" : "slide"}
      visible
      onRequestClose={dismissible ? close : undefined}
      statusBarTranslucent
    >
      <View
        style={{
          flex: 1,
          justifyContent: dialog ? "center" : "flex-end",
          alignItems: "center",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          disabled={!dismissible}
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
            <IconButton
              icon={X}
              label="Close"
              onPress={close}
              disabled={!dismissible}
            />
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
      </View>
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
  const { fontScale } = useWindowDimensions();
  // Use the platform's segmented picker for short choices. Web needs radio
  // semantics, and large text needs room to wrap beyond a native segment.
  if (Platform.OS !== "web" && fontScale <= 1.3)
    return (
      <SegmentedControl
        appearance="dark"
        values={options.map((item) => item.label)}
        selectedIndex={options.findIndex((item) => item.value === value)}
        onChange={({ nativeEvent }) => {
          const item = options[nativeEvent.selectedSegmentIndex];
          if (item) onChange(item.value);
        }}
      />
    );
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: fontScale > 1.3 ? "column" : "row",
        gap: 2,
        padding: 3,
        borderRadius: radius.control,
        backgroundColor: ios ? "rgba(255,255,255,0.08)" : c.subtle,
      }}
    >
      {options.map(({ value: item, label, icon: Icon }) => {
        const on = item === value;
        return (
          <Pressable
            key={item}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: on }}
            onPress={() => onChange(item)}
            style={({ pressed }) => ({
              flex: fontScale > 1.3 ? undefined : 1,
              flexDirection: "row",
              gap: 6,
              minHeight: touch ? 40 : 32,
              paddingHorizontal: 6,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.control - 3,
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
              weight={on ? "600" : "500"}
              color={on ? c.text : c.muted}
              style={{ flexShrink: 1, textAlign: "center" }}
            >
              {label}
            </T>
          </Pressable>
        );
      })}
    </View>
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
  const { fontScale } = useWindowDimensions();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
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
            style={({ pressed }) => ({
              opacity: pressed ? 0.65 : 1,
              flexGrow: fill ? 1 : 0,
              flexBasis: fill && fontScale <= 1.15 ? 0 : "auto",
              minHeight: 44,
              paddingHorizontal: fill ? 4 : 14,
              alignItems: "center",
              justifyContent: "center",
              borderBottomWidth: 2,
              borderBottomColor: on ? accent : "transparent",
              marginBottom: -1,
            })}
          >
            <T
              size={15}
              style={{ textAlign: "center" }}
              weight="600"
              color={on ? accent : c.muted}
            >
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
  const { fontScale, width } = useWindowDimensions();
  const narrow = width / fontScale < 370;
  return (
    <View style={{ flexDirection: "row", gap: narrow ? 4 : 6 }}>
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
              borderRadius: 12,
              borderWidth: ios ? 0 : 1,
              borderColor: on ? accent : c.input,
              backgroundColor: on
                ? accent
                : ios
                  ? "rgba(255,255,255,0.08)"
                  : "transparent",
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <T size={12} weight="500" color={on ? c.onAccent : c.muted}>
              {narrow ? dayNames[day][0] : dayNames[day]}
            </T>
          </Pressable>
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
  const next = shiftDateKey(value, step);
  return (
    <View
      style={[
        layout.row,
        {
          alignSelf: "flex-start",
          maxWidth: "100%",
          gap: 2,
          borderRadius: 999,
          backgroundColor: c.subtle,
        },
      ]}
    >
      <IconButton
        icon={ChevronLeft}
        label={step === 7 ? "Previous week" : "Previous day"}
        onPress={() => change(shiftDateKey(value, -step))}
      />
      <T
        weight="500"
        style={{
          flexShrink: 1,
          paddingHorizontal: 6,
          textAlign: "center",
          fontVariant: ["tabular-nums"],
        }}
      >
        {formatDayShort(value)}
      </T>
      <IconButton
        icon={ChevronRight}
        label={step === 7 ? "Next week" : "Next day"}
        onPress={() => change(next)}
        disabled={next > latest}
      />
    </View>
  );
}
/** A task's state at a glance: open ring, check, review clock, or miss. */
export function Tick({
  done,
  state,
}: {
  done?: boolean;
  state?: "open" | "done" | "review" | "challenged" | "missed" | "off";
}) {
  const accent = useAccent();
  const look = state ?? (done ? "done" : "open");
  const color =
    look === "done"
      ? c.mint
      : look === "review"
        ? accent
        : look === "missed" || look === "challenged"
          ? c.danger
          : c.quiet;
  if (look === "challenged") return <AlertTriangle color={color} size={22} />;
  const filled = look === "done" || look === "missed";
  return (
    <View
      style={{
        borderColor: color,
        borderWidth: 1.5,
        borderStyle: look === "review" ? "dashed" : "solid",
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: filled ? color : "transparent",
        opacity: look === "off" ? 0.5 : 1,
      }}
    >
      {look === "done" && <Check size={14} color={c.bg} strokeWidth={3} />}
      {look === "missed" && <X size={13} color={c.bg} strokeWidth={3} />}
      {look === "review" && (
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: color,
          }}
        />
      )}
    </View>
  );
}
