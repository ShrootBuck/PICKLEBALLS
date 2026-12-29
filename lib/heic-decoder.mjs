import { parentPort, workerData } from "node:worker_threads";
import libheif from "libheif-js/wasm-bundle.js";

// HEIC can contain depth maps and other auxiliary images. Publish only the
// primary image, with the container's rotation and crop applied by libheif.
await libheif.ready;
const decoder = new libheif.HeifDecoder();
const images = decoder.decode(workerData.input);
const image = images.find((item) => item.is_primary()) ?? images[0];
if (!image) throw new Error("Missing HEIC image");
const width = image.get_width();
const height = image.get_height();
if (width <= 0 || height <= 0 || width * height > workerData.pixelLimit)
  throw new Error("Invalid HEIC dimensions");

const data = new Uint8ClampedArray(width * height * 4);
image.display({ data, width, height }, (result) => {
  if (!result) throw new Error("HEIC decode failed");
  const pixels = new Uint8Array(result.data.buffer);
  parentPort.postMessage({ pixels, width, height }, [pixels.buffer]);
});
