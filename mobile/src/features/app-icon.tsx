import { Check } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Image, Pressable, View } from "react-native";
import { appIcon } from "../../modules/pickle-app-icon";
import { appIconChoices } from "../ui/app-icons.generated";
import { Card, c, Notice, T, useAccent } from "../ui/kit";

/** Home screen icon picker. Renders nothing where icons can't be switched. */
export function AppIconPicker({ cell }: { cell: `${number}%` }) {
  const accent = useAccent();
  const [supported, setSupported] = useState(false);
  // iOS remembers the choice itself, so there is nothing to sync.
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!appIcon) return;
    let active = true;
    void Promise.all([appIcon.isSupported(), appIcon.getIconName()]).then(
      ([canSwitch, name]) => {
        if (!active) return;
        setSupported(canSwitch);
        setCurrent(name);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);
  if (!appIcon || !supported) return null;
  const native = appIcon;
  const selected =
    appIconChoices.find((choice) => choice.nativeName === current) ??
    appIconChoices[0];
  const choose = async (name: string | null) => {
    if (busy || name === current) return;
    setBusy(true);
    setError("");
    try {
      setCurrent(await native.setIconName(name));
    } catch {
      setError("Couldn't change the app icon. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title="App icon"
      action={
        <T size={13} color={c.muted}>
          {selected.label}
        </T>
      }
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8 }}>
        {appIconChoices.map((choice) => {
          const on = choice.id === selected.id;
          return (
            <View key={choice.id} style={{ width: cell, alignItems: "center" }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${choice.label} app icon`}
                accessibilityState={{ selected: on, disabled: busy }}
                disabled={busy}
                onPress={() => void choose(choice.nativeName)}
                style={({ pressed }) => ({
                  padding: 3,
                  borderRadius: 18,
                  borderWidth: 2,
                  borderColor: on ? accent : "transparent",
                  opacity: pressed || (busy && !on) ? 0.6 : 1,
                })}
              >
                <Image
                  source={choice.preview}
                  style={{ width: 56, height: 56 }}
                  accessibilityIgnoresInvertColors
                />
                {on && (
                  <View
                    style={{
                      position: "absolute",
                      right: -2,
                      bottom: -2,
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: accent,
                      borderWidth: 2,
                      borderColor: c.card,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Check size={11} color={c.onAccent} strokeWidth={3.5} />
                  </View>
                )}
              </Pressable>
            </View>
          );
        })}
      </View>
      <Notice message={error} />
    </Card>
  );
}
