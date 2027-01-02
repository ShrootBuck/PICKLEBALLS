import { expect, mock, test } from "bun:test";

const deleted: string[] = [];
const launch = mock();
mock.module("expo-image-picker", () => ({ launchImageLibraryAsync: launch }));
mock.module("react-native", () => ({ Platform: { OS: "ios" } }));
mock.module("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache/" } },
  File: class {
    size = 123;
    exists = true;
    type = "image/heic";
    constructor(public uri: string) {}
    delete() {
      deleted.push(this.uri);
    }
  },
}));
const { withLibraryFiles } = await import("../src/data/library");

test("Photos allows ten ordered photos and videos and reads each before cleanup", async () => {
  deleted.length = 0;
  const photo = "file:///cache/ImagePicker/photo.heic";
  const video = "file:///cache/ImagePicker/movie.mov";
  launch.mockResolvedValueOnce({
    canceled: false,
    assets: [
      { uri: photo, fileName: "work.heic" },
      { uri: video, fileName: "clip.mov", mimeType: "video/quicktime" },
    ],
  });
  const result = await withLibraryFiles(
    false,
    true,
    async ({ name, mimeType, index, count }) => {
      expect(deleted).toEqual([]);
      return [name, mimeType, index, count];
    },
  );
  expect(launch).toHaveBeenLastCalledWith(
    expect.objectContaining({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      orderedSelection: true,
    }),
  );
  expect(result).toEqual([
    ["work.heic", "image/heic", 0, 2],
    ["clip.mov", "video/quicktime", 1, 2],
  ]);
  expect(deleted).toEqual([photo, video]);
});

test("screenshot selection is image-only and cancel never starts an upload", async () => {
  launch.mockResolvedValueOnce({ canceled: true, assets: null });
  const read = mock();
  expect(await withLibraryFiles(true, false, read)).toEqual([]);
  expect(launch).toHaveBeenLastCalledWith(
    expect.objectContaining({
      mediaTypes: ["images"],
      allowsMultipleSelection: false,
      selectionLimit: 1,
    }),
  );
  expect(read).not.toHaveBeenCalled();
});

test("oversized selections cannot partially upload and originals are never deleted", async () => {
  deleted.length = 0;
  const read = mock();
  launch.mockResolvedValueOnce({
    canceled: false,
    assets: Array.from({ length: 11 }, () => ({
      uri: "file:///camera/photo.jpg",
    })),
  });
  await expect(withLibraryFiles(false, true, read)).rejects.toThrow("10");
  expect(read).not.toHaveBeenCalled();
  expect(deleted).toEqual([]);
});
