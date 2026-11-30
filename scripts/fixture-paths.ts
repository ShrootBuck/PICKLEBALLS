import { tmpdir } from "node:os";
import { join } from "node:path";

export const fixturePaths = {
  environment: join(tmpdir(), "pb-social-test-env.json"),
  sourceVideo: join(tmpdir(), "pb-video-fixture-source.mp4"),
  video: join(tmpdir(), "pb-video-fixture.mp4"),
  poster: join(tmpdir(), "pb-video-fixture.webp"),
  proofImage: join(tmpdir(), "pb-proof-fixture.png"),
};
