import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export interface SleepDevice {
  authorize(): Promise<void>;
  backgroundRefreshDisabled(): Promise<boolean>;
  connection(user: string): Promise<string | null>;
  start(
    user: string,
    origin: string,
    token: string,
    connectionId: string,
  ): Promise<void>;
  reconcile(user: string | null): Promise<void>;
  disconnect(user: string): Promise<void>;
}
export const sleepDevice =
  Platform.OS === "ios" && !Platform.isPad
    ? requireOptionalNativeModule<SleepDevice>("PickleSleep")
    : null;
