import { expect, mock, test } from "bun:test";
import type { Attachment } from "../src/data/composer-media";

const library = mock(),
  camera = mock(),
  permission = mock(),
  upload = mock(),
  release = mock();
mock.module("expo-image-picker", () => ({
  launchImageLibraryAsync: library,
  launchCameraAsync: camera,
  requestCameraPermissionsAsync: permission,
}));
mock.module("expo-file-system", () => ({
  File: class {
    type = "image/jpeg";
    size = 123;
    constructor(public uri: string) {}
  },
}));
mock.module("../src/data/library", () => ({ releasePickerCopy: release }));
mock.module("../src/data/attachments", () => ({ uploadFile: upload }));
const { chooseAttachments, releaseAttachment, uploadAttachments } =
  await import("../src/data/composer-media");
const asset = (name: string) => ({
  fileName: name,
  assetId: name,
  uri: `file:///cache/${name}`,
});
const first: Attachment = {
  uri: "file:///cache/first",
  key: "first",
  name: "first.jpg",
  mimeType: "image/jpeg",
  size: 123,
};

test("iOS keeps picker copies for review and limits additions to the slots left", async () => {
  library.mockResolvedValueOnce({
    assets: [asset("second.jpg"), asset("third.mov")],
  });
  const added = await chooseAttachments([first], false);
  expect(library).toHaveBeenLastCalledWith(
    expect.objectContaining({ selectionLimit: 9, orderedSelection: true }),
  );
  expect(added.map((item) => item.mimeType)).toEqual([
    "image/jpeg",
    "video/quicktime",
  ]);
  expect(release).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  releaseAttachment(added[0]);
  releaseAttachment({ ...added[1], timelapse: true });
  expect(release.mock.calls).toEqual([[added[0].uri]]);
});

test("duplicate selections clean up new copies without touching the draft", async () => {
  release.mockClear();
  library.mockResolvedValueOnce({
    assets: [
      asset("extra.jpg"),
      { ...asset("new-copy.jpg"), assetId: first.key },
    ],
  });
  await expect(chooseAttachments([first], false)).rejects.toThrow(
    "already selected",
  );
  expect(release.mock.calls).toEqual([
    ["file:///cache/extra.jpg"],
    ["file:///cache/new-copy.jpg"],
  ]);
});

test("camera denial and cancellation leave attachments alone", async () => {
  permission
    .mockResolvedValueOnce({ granted: false })
    .mockResolvedValueOnce({ granted: true });
  await expect(chooseAttachments([], true)).rejects.toThrow("camera access");
  expect(camera).not.toHaveBeenCalled();
  camera.mockResolvedValueOnce({ canceled: true });
  expect(await chooseAttachments([first], true)).toEqual([]);
  expect(camera).toHaveBeenCalledWith(
    expect.objectContaining({ mediaTypes: ["images"] }),
  );
});

test("retry resumes after completed uploads, preserving timelapse and attachment order", async () => {
  const items = [
    { ...first },
    { ...first, id: "timelapse", timelapse: true },
    { ...first, uri: "file:///cache/last" },
  ];
  upload
    .mockResolvedValueOnce("photo")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce("last");
  await expect(uploadAttachments("circle", items, () => {})).rejects.toThrow(
    "offline",
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await uploadAttachments("circle", items, () => {})).toEqual([
      "photo",
      "timelapse",
      "last",
    ]);
  }
  expect(upload.mock.calls.map(([, file]) => file.uri)).toEqual([
    first.uri,
    items[2].uri,
    items[2].uri,
  ]);
});
