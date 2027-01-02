import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import * as Updates from "expo-updates";
import { Platform } from "react-native";

// Native values come from the installed binary, even after an OTA update.
const version = nativeApplicationVersion;
const build = nativeBuildVersion;
const updateId = Updates.isEmbeddedLaunch ? "embedded" : Updates.updateId;
const channel = Updates.channel;
export const mobileReleaseHeader =
  Platform.OS === "ios"
    ? JSON.stringify({
        version,
        build,
        channel,
        updateId,
        runtime: Updates.runtimeVersion,
      })
    : null;
export const versionLabel = version
  ? `Version ${version}${build ? ` (${build})` : ""}`
  : "Development build";
export const updateLabel = [
  channel,
  updateId === "embedded"
    ? "Built-in release"
    : updateId
      ? `Update ${updateId.slice(0, 8)}`
      : null,
]
  .filter(Boolean)
  .join(" · ");
