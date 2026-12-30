import { File } from "expo-file-system";
import * as Picker from "expo-image-picker";
import {
  maxMediaCount,
  mediaMimeType,
  uploadTicketSchema,
} from "../../../lib/media-policy";
import { uploadFile } from "./attachments";
import { releasePickerCopy } from "./library";

export type Attachment = {
  uri: string;
  key: string;
  name: string;
  mimeType: string;
  size: number;
  id?: string;
  timelapse?: boolean;
};

export function releaseAttachment(item: Attachment) {
  if (!item.timelapse) releasePickerCopy(item.uri);
}

export async function chooseAttachments(
  current: Attachment[],
  camera: boolean,
) {
  const limit = maxMediaCount - current.length;
  if (limit <= 0) return [];
  if (camera && !(await Picker.requestCameraPermissionsAsync()).granted)
    throw new Error("Allow camera access in Settings to take a photo.");
  const result = camera
    ? await Picker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 })
    : await Picker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: limit,
        shouldDownloadFromNetwork: true,
      });
  if (result.canceled) return [];
  const keys = new Set(current.map((item) => item.key));
  try {
    if (result.assets.length > limit)
      throw new Error("You can attach up to six files.");
    return result.assets.map((asset) => {
      const file = new File(asset.uri);
      const name = asset.fileName || file.name;
      const mimeType = mediaMimeType({
        name,
        type: asset.mimeType || file.type,
      });
      const size = file.size;
      const key = asset.assetId || `${name}:${size}`;
      if (keys.has(key)) throw new Error(`${name} is already selected.`);
      keys.add(key);
      if (!uploadTicketSchema.safeParse({ mimeType, sizeBytes: size }).success)
        throw new Error("Choose photos up to 100 MB or videos up to 5 GB.");
      return { uri: asset.uri, key, name, mimeType, size };
    });
  } catch (error) {
    for (const asset of result.assets) releasePickerCopy(asset.uri);
    throw error;
  }
}

// Hold on to each completed ticket across a failed upload or post retry.
export async function uploadAttachments(
  circle: string,
  items: Attachment[],
  progress: (fraction: number) => void,
) {
  const ids: string[] = [];
  for (const [index, item] of items.entries()) {
    item.id ??= await uploadFile(
      circle,
      new File(item.uri),
      item.mimeType,
      undefined,
      (part) => progress((index + part) / items.length),
    );
    ids.push(item.id);
  }
  return ids;
}
