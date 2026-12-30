import {
  Bath,
  Briefcase,
  CloudSun,
  Dumbbell,
  Fingerprint,
  GraduationCap,
  Handshake,
  Heart,
  HeartHandshake,
  HeartPulse,
  House,
  ListChecks,
  type LucideIcon,
  Moon,
  Newspaper,
  Palette,
  Plane,
  Shapes,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react-native";

import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import Svg, {
  Circle,
  Defs,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";
import {
  formatFeelings,
  type ImpactId,
  impactDetails,
  moodLevelLabel,
} from "../../../lib/mood";
import { alpha, c, layout, mix, T, useTheme } from "../ui/kit";

export const impactIcons: Record<ImpactId, LucideIcon> = {
  school: GraduationCap,
  work: Briefcase,
  tasks: ListChecks,
  friends: Users,
  family: House,
  partner: Heart,
  dating: HeartHandshake,
  community: Handshake,
  health: HeartPulse,
  fitness: Dumbbell,
  sleep: Moon,
  "self-care": Bath,
  hobbies: Palette,
  phone: Smartphone,
  money: Wallet,
  weather: CloudSun,
  travel: Plane,
  news: Newspaper,
  identity: Fingerprint,
  spirituality: Sparkles,
};

// sRGB samples of web's OKLCH gradient for iOS and react-native-svg.
export const spectrum = [
  "#a06aec",
  "#8f77f4",
  "#7d83f7",
  "#6d97f8",
  "#65a8f3",
  "#61bcf0",
  "#6ccdea",
  "#4be0d3",
  "#74eaa1",
  "#bce268",
  "#f6d13f",
  "#ffb829",
  "#ffa034",
] as const;
export function moodTint(value: number) {
  const at =
    ((Math.max(-100, Math.min(100, value)) + 100) * (spectrum.length - 1)) /
    200;
  const lower = Math.floor(at);
  return mix(spectrum[Math.ceil(at)], spectrum[lower], at - lower);
}

const spikes = 10;
const petals = 8;

/** Sharp spikes when unpleasant, a circle at neutral, soft petals when pleasant. */
function shapePath(valence: number) {
  const t = Math.min(1, Math.max(-1, valence / 100));
  const pleasant = t > 0;
  const k = pleasant ? petals : spikes;
  const amplitude = Math.abs(t) * (pleasant ? 0.3 : 0.34);
  const steps = 240;
  let d = "";
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const wave = pleasant
      ? Math.abs(Math.cos((k * theta) / 2)) ** 0.6
      : 1 - Math.abs(Math.sin((k * theta) / 2)) ** 0.6;
    const r = 100 * (1 - amplitude + amplitude * wave);
    d += `${i ? "L" : "M"}${(r * Math.sin(theta)).toFixed(2)} ${(-r * Math.cos(theta)).toFixed(2)}`;
  }
  return `${d}Z`;
}

export function MoodShape({
  value,
  size,
  animate = false,
}: {
  value: number;
  size: number;
  animate?: boolean;
}) {
  const { reduceMotion } = useTheme();
  const d = useMemo(() => shapePath(value), [value]);
  const color = moodTint(value);
  const turn = 180 / (value > 0 ? petals : spikes);
  return (
    <View style={{ width: size, height: size }}>
      {animate && (
        <Svg
          pointerEvents="none"
          width={size * 1.5}
          height={size * 1.5}
          style={{ position: "absolute", top: -size / 4, left: -size / 4 }}
          viewBox="0 0 200 200"
        >
          <Defs>
            <RadialGradient id="glow" cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0%" stopColor={color} stopOpacity={0.52} />
              <Stop offset="100%" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={100} cy={100} r={100} fill="url(#glow)" />
        </Svg>
      )}
      {[1, 0.86, 0.72].map((scale, index) => (
        <Animated.View
          key={scale}
          style={[
            StyleSheet.absoluteFill,
            { opacity: [0.3, 0.5, 1][index] },
            animate &&
              !reduceMotion &&
              index < 2 && {
                animationName: {
                  from: { transform: [{ rotate: "0deg" }] },
                  to: { transform: [{ rotate: index ? "-360deg" : "360deg" }] },
                },
                animationTimingFunction: "linear",
                animationIterationCount: "infinite",
                animationDuration: index ? 36000 : 48000,
              },
          ]}
        >
          <Svg width={size} height={size} viewBox="-100 -100 200 200">
            <Defs>
              <RadialGradient id="fill" cx="50%" cy="38%" rx="70%" ry="70%">
                <Stop offset="0%" stopColor={mix("#ffffff", color, 0.42)} />
                <Stop offset="100%" stopColor={color} />
              </RadialGradient>
            </Defs>
            <Path
              d={d}
              fill="url(#fill)"
              transform={`rotate(${turn * (1 - index / 2)}) scale(${scale})`}
            />
          </Svg>
        </Animated.View>
      ))}
    </View>
  );
}

export function MoodSummary({
  value,
  feelings = [],
  impacts = [],
  card = false,
}: {
  value: number;
  feelings?: string[];
  impacts?: string[];
  card?: boolean;
}) {
  const color = moodTint(value);
  return (
    <View
      style={[
        layout.row,
        { gap: 12 },
        card && {
          padding: 14,
          borderRadius: 14,
          backgroundColor: alpha(color, 0.09),
          borderWidth: 1,
          borderColor: alpha(color, 0.28),
        },
      ]}
    >
      <MoodShape value={value} size={card ? 46 : 54} />
      <View style={[layout.flex, { gap: 3 }]}>
        <T size={17} weight="600" color={mix("#ffffff", color, 0.3)}>
          {moodLevelLabel(value)}
        </T>
        {!!feelings.length && <T color={c.muted}>{formatFeelings(feelings)}</T>}
        {!!impacts.length && (
          <View style={layout.wrap}>
            {impacts.map((id) => {
              const item = impactDetails(id);
              const Icon = item ? impactIcons[item.id] : Shapes;
              return (
                <View style={[layout.row, { gap: 4 }]} key={id}>
                  <Icon size={14} color={color} />
                  <T size={13} color={c.muted}>
                    {item?.label ?? id}
                  </T>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}
