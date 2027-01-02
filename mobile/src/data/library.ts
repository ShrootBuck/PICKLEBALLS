import { File as LocalFile, Paths } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";
import { Platform } from "react-native";

import { maxMediaCount } from "../../../lib/media-policy";

// Keep picker copies alive until the upload or screenshot read has finished.
export async function withLibraryFiles<T>(
  photosOnly: boolean,
  multiple: boolean,
  read: (selection: {
    file: File | LocalFile;
    mimeType: string;
    name: string;
    index: number;
    count: number;
  }) => Promise<T>,
): Promise<T[]> {
  const limit = multiple ? maxMediaCount : 1;
  const picked = await launchImageLibraryAsync({
    mediaTypes: photosOnly ? ["images"] : ["images", "videos"],
    allowsMultipleSelection: multiple,
    orderedSelection: multiple,
    selectionLimit: limit,
    shouldDownloadFromNetwork: true,
  });
  if (picked.canceled) return [];
  const { assets } = picked;
  try {
    // Web does not enforce the native selection limit.
    if (assets.length > limit)
      throw new Error(
        multiple
          ? `Choose up to ${maxMediaCount} attachments at a time.`
          : "Choose one attachment.",
      );
    const result: T[] = [];
    for (const [index, asset] of assets.entries()) {
      const file =
        Platform.OS === "web" ? asset.file : new LocalFile(asset.uri);
      if (!file?.size)
        throw new Error("This file is empty or could not be opened.");
      const mimeType = asset.mimeType || file.type;
      if (photosOnly && !mimeType.startsWith("image/"))
        throw new Error("Choose a screenshot.");
      result.push(
        await read({
          file,
          mimeType,
          name: asset.fileName || file.name,
          index,
          count: assets.length,
        }),
      );
    }
    return result;
  } finally {
    for (const { uri } of assets) {
      releasePickerCopy(uri);
    }
  }
}

export function releasePickerCopy(uri: string) {
  try {
    if (Platform.OS === "web") URL.revokeObjectURL(uri);
    else if (uri.startsWith(`${Paths.cache.uri.replace(/\/$/, "")}/`)) {
      const copy = new LocalFile(uri);
      if (copy.exists) copy.delete();
    }
  } catch {
    // A cache cleanup failure must not turn a successful upload into a retry.
  }
}
