import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { TimelapsePlayer } from "../../modules/pickle-timelapse";
import { clock, outputSeconds, viewfinder } from "../data/capture";
import { sessionUri, type TimelapseMeta } from "../data/timelapses";
import { Button, c, layout, T, useAccent } from "../ui/kit";

/** Keep the clock local. A playback tick must never re-read metadata or trigger
 * a write. A scrub pauses and seeks, even if the decoder is still catching up. */
export function ClipPlayer({
  meta,
  expanded,
  expand,
  suspended,
}: {
  meta: TimelapseMeta;
  expanded: boolean;
  expand: () => void;
  suspended: boolean;
}) {
  const accent = useAccent();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [fraction, setFraction] = useState(0);
  const position = useRef(0);
  const trackWidth = useRef(0);
  const directory = useMemo(() => sessionUri(meta.id), [meta.id]);
  const seconds = outputSeconds(meta.spec, meta.summary.activeSeconds);
  const frame = viewfinder(
    size.width,
    size.height,
    9 / 16,
    meta.summary.width > meta.summary.height,
  );
  const seek = useCallback((next: number) => {
    position.current = Math.min(1, Math.max(0, next));
    setFraction(position.current);
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") setPlaying(false);
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!playing) return;
    if (suspended) {
      setPlaying(false);
      return;
    }
    const start = performance.now() - position.current * seconds * 1000;
    const timer = setInterval(() => {
      const next = (performance.now() - start) / (1000 * seconds);
      seek(next);
      if (next >= 1) setPlaying(false);
    }, 1000 / 30);
    return () => clearInterval(timer);
  }, [playing, seconds, suspended, seek]);
  const toggle = () => {
    if (!ready || suspended || error) return;
    if (position.current >= 1) seek(0);
    setPlaying((v) => !v);
  };
  const scrub = (x: number) => {
    setPlaying(false);
    if (trackWidth.current > 0) seek(x / trackWidth.current);
  };
  const Icon = playing ? Pause : fraction >= 1 ? RotateCcw : Play;
  const Expand = expanded ? Minimize2 : Maximize2;
  const readout = (s: number) => (seconds < 60 ? `${s.toFixed(1)}s` : clock(s));
  const disabled = !ready || !!error || suspended;
  return (
    <View style={layout.flex}>
      <View
        style={styles.stage}
        onLayout={({ nativeEvent: { layout } }) => setSize(layout)}
      >
        {TimelapsePlayer && frame.width > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Timelapse preview"
            disabled={disabled}
            onPress={toggle}
            style={frame}
          >
            <TimelapsePlayer
              key={attempt}
              pointerEvents="none"
              directory={directory}
              spec={meta.spec}
              fraction={fraction}
              onReady={() => {
                setReady(true);
                setError("");
              }}
              onFailure={(event) => {
                setPlaying(false);
                setError(
                  event.nativeEvent.message || "Couldn't load the preview.",
                );
              }}
              style={StyleSheet.absoluteFill}
            />
          </Pressable>
        )}
        {error ? (
          <View style={styles.failure}>
            <T style={{ textAlign: "center" }}>{error}</T>
            <Button
              label="Retry preview"
              onPress={() => {
                setReady(false);
                setError("");
                setAttempt((n) => n + 1);
              }}
            />
          </View>
        ) : (
          !ready && (
            <ActivityIndicator color={c.text} style={StyleSheet.absoluteFill} />
          )
        )}
      </View>
      <View style={styles.transport}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? "Pause playback" : "Play"}
          disabled={disabled}
          onPress={toggle}
          style={styles.control}
        >
          <Icon
            color={disabled ? c.quiet : c.text}
            size={20}
            fill={Icon === RotateCcw ? "none" : c.text}
          />
        </Pressable>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="Video position"
          accessibilityValue={{
            min: 0,
            max: 100,
            now: Math.round(fraction * 100),
            text: readout(fraction * seconds),
          }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) => {
            setPlaying(false);
            seek(
              fraction +
                (e.nativeEvent.actionName === "increment" ? 0.1 : -0.1),
            );
          }}
          onLayout={(e) => {
            trackWidth.current = e.nativeEvent.layout.width;
          }}
          onStartShouldSetResponder={() => !disabled}
          onResponderGrant={(e) => scrub(e.nativeEvent.locationX)}
          onResponderMove={(e) => scrub(e.nativeEvent.locationX)}
          style={styles.scrubber}
        >
          <View pointerEvents="none" style={styles.track}>
            <View
              style={{
                width: `${fraction * 100}%`,
                height: 4,
                borderRadius: 2,
                backgroundColor: accent,
              }}
            />
            <View
              style={[
                styles.knob,
                { left: `${fraction * 100}%`, backgroundColor: accent },
              ]}
            />
          </View>
        </View>
        <Text style={styles.clock}>
          {readout(fraction * seconds)}{" "}
          <Text style={{ color: c.quiet }}>/ {readout(seconds)}</Text>
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Exit full screen" : "Full screen"}
          onPress={expand}
          style={styles.control}
        >
          <Expand size={18} color={c.text} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#050507",
  },
  failure: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: c.bg,
    gap: 12,
    padding: 16,
  },
  transport: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    height: 56,
    gap: 7,
  },
  control: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  scrubber: { flex: 1, justifyContent: "center", height: 48, marginRight: 9 },
  track: { height: 4, borderRadius: 2, backgroundColor: c.raised },
  knob: {
    position: "absolute",
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: -7,
    top: -5,
  },
  clock: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    fontWeight: "500",
    color: c.text,
  },
});
