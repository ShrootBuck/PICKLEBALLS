import { requireOptionalNativeModule } from "expo";

type NativeAppIcon = {
  isSupported(): Promise<boolean>;
  getIconName(): Promise<string | null>;
  setIconName(name: string | null): Promise<string | null>;
};

/** Missing on Android, web, and Expo Go, where icons can't be switched. */
export const appIcon =
  requireOptionalNativeModule<NativeAppIcon>("PickleAppIcon");
