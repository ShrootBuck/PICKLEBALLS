import { LinearGradient } from "expo-linear-gradient";
import { ArrowLeft, ArrowRight, X } from "lucide-react-native";
import { type ReactNode, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  alpha,
  Button,
  c,
  IconButton,
  layout,
  Notice,
  T,
  useTheme,
} from "../ui/kit";

export function ComposerSheet({
  title,
  description,
  steps,
  step,
  tint,
  children,
  close,
  back,
  next,
  label,
  busy,
  disabled,
  error,
  extra,
  selected,
  final,
}: {
  title: string;
  description: string;
  steps: string[];
  step: number;
  tint?: string;
  children: ReactNode;
  close: () => void;
  back?: () => void;
  next: () => void;
  label: string;
  busy: boolean;
  disabled?: boolean;
  error?: string;
  extra?: ReactNode;
  selected?: ReactNode;
  final?: boolean;
}) {
  const { accent, reduceMotion } = useTheme();
  const { width, height } = useWindowDimensions();
  const [offset, setOffset] = useState(0);
  const color = tint ?? accent;
  const locked = busy || disabled;
  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={width >= 700 ? "formSheet" : "pageSheet"}
      allowSwipeDismissal={!busy}
      onRequestClose={busy ? undefined : close}
    >
      <SafeAreaProvider
        onLayout={({ nativeEvent: { layout } }) =>
          setOffset(
            Math.max(0, (height - layout.height) / (width >= 700 ? 2 : 1)),
          )
        }
      >
        <SafeAreaView
          style={{ flex: 1, backgroundColor: c.bg }}
          edges={["left", "right", "bottom"]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[alpha(color, tint ? 0.22 : 0.11), alpha(color, 0)]}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: "47%",
            }}
          />
          <KeyboardAvoidingView
            behavior="padding"
            keyboardVerticalOffset={offset}
            style={layout.flex}
          >
            <View
              style={[
                layout.row,
                { paddingLeft: 20, paddingRight: 10, paddingTop: 10 },
              ]}
            >
              <View style={[layout.flex, { gap: 9 }]}>
                <T size={13} weight="500" color={c.muted}>
                  Step {step + 1} of {steps.length} · {steps[step]}
                </T>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {steps.map((name, i) => (
                    <View
                      key={name}
                      style={{
                        height: 4,
                        borderRadius: 4,
                        flex: 1,
                        backgroundColor: i <= step ? color : "#ffffff22",
                      }}
                    />
                  ))}
                </View>
              </View>
              <IconButton
                label="Close"
                icon={X}
                disabled={busy}
                onPress={close}
              />
            </View>
            <ScrollView
              key={step}
              contentContainerStyle={{ flexGrow: 1, padding: 20, gap: 20 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              <View style={{ gap: 6 }}>
                <View style={layout.row}>
                  <View accessibilityRole="header" style={layout.flex}>
                    <T weight="600" size={25}>
                      {title}
                    </T>
                  </View>
                  {extra}
                </View>
                <T size={15} color={c.muted}>
                  {description}
                </T>
              </View>
              {children}
            </ScrollView>
            <View
              style={{
                paddingHorizontal: 20,
                paddingVertical: 14,
                gap: 12,
                borderTopWidth: 1,
                borderColor: c.line,
              }}
            >
              {selected}
              <Notice message={error} />
              <View style={layout.row}>
                {back && (
                  <Button
                    icon={ArrowLeft}
                    label="Back"
                    kind="outline"
                    disabled={busy}
                    onPress={() => {
                      Keyboard.dismiss();
                      back();
                    }}
                  />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  disabled={locked}
                  accessibilityState={{ disabled: locked, busy }}
                  onPress={() => {
                    Keyboard.dismiss();
                    next();
                  }}
                  style={({ pressed }) => [
                    layout.flex,
                    layout.row,
                    {
                      justifyContent: "center",
                      backgroundColor: color,
                      borderRadius: 15,
                      borderCurve: "continuous",
                      minHeight: 48,
                      padding: 10,
                      opacity: locked ? 0.48 : pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <T
                    size={16}
                    weight="600"
                    color={c.bg}
                    style={{ flexShrink: 1, textAlign: "center" }}
                  >
                    {label}
                  </T>
                  {!final && <ArrowRight size={18} color={c.bg} />}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
