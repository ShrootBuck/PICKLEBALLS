// One FFmpeg job at a time. Uploads someone is waiting on go first: when one
// arrives while background copies are being made, the background job is asked
// to stop and is queued again later by the recovery sweep.
export function createEncodeLane() {
  let tail: Promise<unknown> = Promise.resolve();
  let background: AbortController | undefined;
  return async function run<T>(
    kind: "upload" | "background",
    work: (yieldSignal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (kind === "upload") background?.abort();
    const previous = tail;
    let release = () => {};
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const controller = new AbortController();
    if (kind === "background") background = controller;
    try {
      return await work(controller.signal);
    } finally {
      if (background === controller) background = undefined;
      release();
    }
  };
}
