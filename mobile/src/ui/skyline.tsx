import { LinearGradient } from "expo-linear-gradient";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient as Gradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { alpha, c, mix, useAccent } from "./kit";

// Keep the sun round when the same illustration spans an iPhone or an iPad.
// Only the sky and the distant mountains extend under the text on the left.
export const Skyline = memo(function Skyline() {
  const accent = useAccent();
  const night = mix(accent, "#181428", 0.09);
  const glow = mix(accent, "#ff9157", 0.52);
  const rose = mix(accent, "#a4376c", 0.46);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: night, overflow: "hidden" },
      ]}
    >
      <View
        style={{
          position: "absolute",
          right: 0,
          bottom: 0,
          height: "100%",
          aspectRatio: 2.45,
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 392 160">
          <Defs>
            <Gradient id="dusk" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={mix(accent, "#221d47", 0.16)} />
              <Stop offset="0.34" stopColor={mix(accent, "#814468", 0.31)} />
              <Stop offset="0.68" stopColor={glow} />
              <Stop offset="1" stopColor="#ffd58e" />
            </Gradient>
            <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#fff8be" />
              <Stop offset="0.52" stopColor="#ffc086" stopOpacity={0.43} />
              <Stop offset="1" stopColor={glow} stopOpacity={0} />
            </RadialGradient>
            <Gradient id="sun" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#fffce7" />
              <Stop offset="1" stopColor="#ffca87" />
            </Gradient>
          </Defs>
          <Rect width="392" height="160" fill="url(#dusk)" />
          <Circle cx="298" cy="82" r="83" fill="url(#halo)" />
          <Circle cx="298" cy="82" r="30" fill="url(#sun)" />
          <G fill="#fff6de" opacity={0.9}>
            <Path d="M234 23l1.1 4.2 3.9.8-3.9.9L234 33l-1-4.1-4-.9 4-.8zM355 30l.7 2.4 2.3.6-2.3.6L355 36l-.7-2.4-2.3-.6 2.3-.6z" />
            <Circle cx="194" cy="41" r="1.1" />
            <Circle cx="221" cy="12" r=".7" />
            <Circle cx="273" cy="18" r="1" />
            <Circle cx="253" cy="40" r=".8" />
            <Circle cx="321" cy="35" r=".9" />
            <Circle cx="367" cy="12" r=".9" />
            <Circle cx="306" cy="9" r=".7" />
            <Circle cx="383" cy="42" r="1" />
          </G>
          <G fill="#ffe0bb" opacity={0.48}>
            <Path d="M178 66l23-2 16 1 12-3 15 2 5 2 23 1zM312 75l14-2 4-2 18-1 5-2 27 2 12-2v6zM241 78l13-2h21l9 1z" />
          </G>
          <Path
            fill={rose}
            d="M0 87L112 69 166 83 185 75 197 76 215 86 226 83 244 89 251 88 275 105 285 103 303 94 310 96 323 87 330 87 351 75 362 78 378 67 392 64V160H0Z"
          />
          <Path
            fill={mix(accent, "#652947", 0.29)}
            d="M0 84L82 76 135 84 169 87 184 92 220 87 229 89 244 99 255 100 273 110 294 112 312 104 327 102 342 105 364 84 381 89 392 83V160H0Z"
          />
          <Path
            fill={mix(accent, "#421d40", 0.17)}
            d="M0 94L111 95 175 113 193 110 207 97 219 97 226 95 235 93 245 101 252 104 269 121 289 124 313 119 348 101 357 100 373 92 392 89V160H0Z"
          />
          <Path
            fill={mix(accent, "#231630", 0.11)}
            d="M0 103L136 98 174 112 191 117 205 117 220 121 231 118 256 127 280 143 302 142 317 136 338 129 369 107 392 105V160H0Z"
          />
          <G fill="#191325">
            <Path d="M0 122L115 113 180 132 219 142 233 146 245 144 268 150 303 146 316 140 331 137 340 128 355 126 366 118 375 120 392 114V160H0Z" />
            <Path d="M348 136V101Q337 101 337 90V81C337 77 342 77 342 81V90Q342 95 348 95V61C348 55 355 55 355 61V85Q362 85 362 79V71C362 67 367 67 367 71V80Q367 91 355 91V136Z" />
            <Path d="M320 144V128Q314 128 314 122V118C314 116 317 116 317 118V122Q317 125 320 125V110C320 107 324 107 324 110V119Q327 119 327 116V114C327 112 330 112 330 114V117Q330 122 324 122V144Z" />
            <Path d="M369 124l-7-11 8 6-1-10 4 9 6-8-3 9 9-4-7 9zM287 150l-6-8 8 4 1-7 3 7 6-6-2 7z" />
          </G>
        </Svg>
        <LinearGradient
          colors={[
            night,
            alpha(night, 0.96),
            alpha(night, 0.68),
            alpha(night, 0),
          ]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          locations={[0, 0.26, 0.47, 0.72]}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <LinearGradient
        colors={["transparent", alpha(c.bg, 0.3)]}
        start={{ x: 0, y: 0.65 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});
