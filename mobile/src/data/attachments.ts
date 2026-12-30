import { fetch as nativeFetch } from "expo/fetch";
import { FileMode, File as LocalFile } from "expo-file-system";
import { Platform } from "react-native";
import type { TimelapseSession } from "../../../lib/timelapse-policy";
import { request } from "./api";
import { withLibraryFiles } from "./library";

type Ticket = { id: string; url?: string; partSize?: number };
export async function pickMedia(
  circle: string,
  photosOnly = false,
  multiple = true,
  progress?: (label: string) => void,
) {
  return withLibraryFiles(
    photosOnly,
    multiple,
    ({ file, mimeType, index, count }) => {
      progress?.(`Uploading ${index + 1} of ${count}…`);
      return uploadFile(circle, file, mimeType);
    },
  );
}

/**
 * Uploads one file in parts and returns its media ID. `timelapse` marks a
 * video this app recorded, so it can show a "Recorded in app" badge.
 */
export async function uploadFile(
  circle: string,
  file: File | LocalFile,
  mimeType: string,
  timelapse?: TimelapseSession,
  progress?: (fraction: number) => void,
) {
  const ticket = await request<Ticket>("/api/media", {
    circle,
    method: "POST",
    body: { mimeType, sizeBytes: file.size, timelapse },
  });
  const endpoint = `/api/media/${encodeURIComponent(ticket.id)}`;
  const handle =
    ticket.partSize && file instanceof LocalFile && Platform.OS !== "web"
      ? file.open(FileMode.ReadOnly)
      : null;
  try {
    const step = ticket.partSize ?? file.size;
    for (let offset = 0; offset < file.size; offset += step) {
      const length = Math.min(step, file.size - offset);
      const part = Math.floor(offset / step) + 1;
      let done = false;
      for (let attempt = 0; attempt < 3 && !done; attempt++) {
        try {
          const url = ticket.partSize
            ? (
                await request<{ url: string }>(endpoint, {
                  circle,
                  method: "PATCH",
                  body: { part },
                })
              ).url
            : ticket.url;
          if (!url)
            throw new Error(
              "The server did not provide an upload destination.",
            );
          const headers = ticket.partSize
            ? undefined
            : { "Content-Type": mimeType };
          let response: Response;
          if (Platform.OS === "web")
            response = await fetch(url, {
              method: "PUT",
              headers,
              body: (file as File).slice(offset, offset + length),
              credentials: "omit",
            });
          else {
            if (handle) handle.offset = offset;
            response = await nativeFetch(url, {
              method: "PUT",
              headers,
              body: handle
                ? await handle.readBytes(length)
                : (file as LocalFile),
              credentials: "omit",
            });
          }
          if (!response.ok)
            throw new Error("Upload failed. Check your connection.");
          done = true;
          progress?.((offset + length) / file.size);
        } catch (error) {
          if (attempt === 2) throw error;
          await new Promise((resolve) =>
            setTimeout(resolve, 500 * (attempt + 1)),
          );
        }
      }
    }
  } finally {
    handle?.close();
  }
  await request(endpoint, { circle, method: "POST" });
  return ticket.id;
}
