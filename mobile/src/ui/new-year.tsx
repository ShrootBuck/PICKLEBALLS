import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef } from "react";
import {
  Animated,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { SvgXml } from "react-native-svg";
import { bursts, stars, yearArt } from "../../../lib/new-year";

export function NewYear({ day }: { day: string }) {
  const year = day.slice(0, 4);
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const progress = useRef(new Animated.Value(1)).current;
  function replay() {
    if (reduced) return;
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 1500,
      useNativeDriver: true,
    }).start();
  }
  useEffect(() => {
    if (reduced) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 1500,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reduced]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Happy New Year ${year}! Replay fireworks`}
      onPress={replay}
    >
      <LinearGradient
        colors={["#442040", "#201630", "#472140"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.4 }}
        style={{
          height: 108,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: "#69405e",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {["left", "right"].map((side) => (
          <View
            key={side}
            style={{
              position: "absolute",
              width: "50%",
              [side]: -90,
              overflow: "hidden",
              opacity: 0.66,
            }}
          >
            <SvgXml xml={stars} width={320} height={100} />
          </View>
        ))}
        {bursts.slice(0, width >= 800 ? 4 : 2).map(({ x, size, xml }, i) => {
          const diameter = Math.min(size, width < 360 ? 42 : width * 0.18);
          const inputRange = [0, 0.35, 0.7, 0.71, 1].map(
            (n) => n * 0.7 + i * 0.1,
          );
          return (
            <Animated.View
              key={x}
              style={{
                position: "absolute",
                left: `${x}%`,
                marginLeft: -diameter / 2,
                opacity: progress.interpolate({
                  inputRange,
                  outputRange: [0, 1, 0, 0, 1],
                  extrapolate: "clamp",
                }),
                transform: [
                  {
                    scale: progress.interpolate({
                      inputRange,
                      outputRange: [0.05, 1.2, 1.35, 0.4, 1],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            >
              <SvgXml xml={xml} width={diameter} height={diameter} />
            </Animated.View>
          );
        })}
        <SvgXml xml={yearArt(year)} width={182} height={52} />
        <Text
          maxFontSizeMultiplier={1.2}
          style={{
            color: "#fff1dc",
            fontSize: 12,
            fontWeight: "800",
            letterSpacing: 2.2,
            marginTop: 4,
          }}
        >
          HAPPY NEW YEAR!
        </Text>
      </LinearGradient>
    </Pressable>
  );
}
