import type {
  Native,
  RecorderStatus,
  RecordingSummary,
} from "../../modules/pickle-timelapse";

type Camera = Pick<
  Native,
  | "startRecording"
  | "stopRecording"
  | "setPaused"
  | "cancelRecording"
  | "stopPreview"
>;
type Command =
  | "opening"
  | "switching"
  | "starting"
  | "pausing"
  | "resuming"
  | "saving"
  | "discarding";
export type CameraState = {
  command: Command | null;
  status: RecorderStatus | null;
};

const capturing = (status: RecorderStatus | null) =>
  status?.state === "recording" || status?.state === "paused";

export function captureControls({ command, status }: CameraState) {
  const running = capturing(status);
  const ready = !!status && status.frames >= 2;
  const interrupted = !!status?.interrupted;
  const failed = !!status?.error;
  return {
    running,
    paused: status?.state === "paused",
    canStart: !command && status?.state === "previewing" && !interrupted,
    canPause: !command && running && ready && !failed && !interrupted,
    canSave: !command && running && ready,
    canDiscard: !command && running,
  };
}

// The camera is a shared native singleton. A newly mounted recorder must wait
// for the preceding screen to finish writing and release its preview.
let released = Promise.resolve();

export class CameraSession {
  private id: string | null = null;
  private status: RecorderStatus | null = null;
  private command: Command | null = null;
  private pending: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private native: Camera,
    private change: (state: CameraState) => void,
    private failure: (message: string) => void,
  ) {}

  get state() {
    return { status: this.status, command: this.command };
  }

  get activeId() {
    return this.id;
  }

  receive = (status: RecorderStatus) => {
    // An idle update during finalization must not put Start under a second tap.
    if (this.closed || (status.sessionId ?? null) !== this.id) return;
    this.status = status;
    this.change(this.state);
  };

  private run(command: Command, work: () => Promise<void>) {
    if (this.closed || this.command) return;
    this.command = command;
    this.change(this.state);
    this.pending = this.perform(work);
  }

  private async perform(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      if (!this.closed)
        this.failure(
          error instanceof Error
            ? error.message
            : "The camera couldn't complete that action.",
        );
    } finally {
      this.command = null;
      if (!this.closed) this.change(this.state);
    }
  }

  open(work: () => Promise<void>) {
    const previous = released;
    this.run("opening", async () => {
      await previous;
      if (!this.closed) await work();
    });
  }

  switch(work: () => Promise<void>) {
    if (captureControls(this.state).canStart) this.run("switching", work);
  }

  start(
    create: () => { id: string; uri: string },
    interval: number,
    stageFrames: number,
  ) {
    if (!captureControls(this.state).canStart || this.id) return;
    this.run("starting", async () => {
      const next = create();
      this.id = next.id;
      try {
        await this.native.startRecording(next.uri, interval, stageFrames);
      } catch (error) {
        this.id = null;
        throw error;
      }
    });
  }

  pause(paused: boolean) {
    const controls = captureControls(this.state);
    if (!controls.canPause || controls.paused === paused) return;
    this.run(paused ? "pausing" : "resuming", () =>
      this.native.setPaused(paused),
    );
  }

  save(finish: (id: string, summary: RecordingSummary) => void) {
    const id = this.id;
    if (!id || !captureControls(this.state).canSave) return;
    this.run("saving", async () => {
      try {
        const summary = await this.native.stopRecording();
        finish(id, summary);
      } finally {
        this.reset();
      }
    });
  }

  discard(remove: (id: string) => void) {
    const id = this.id;
    if (!id || !captureControls(this.state).canDiscard) return;
    this.run("discarding", async () => {
      await this.native.cancelRecording();
      this.reset();
      remove(id);
    });
  }

  private reset() {
    this.id = null;
    this.status = {
      state: "previewing",
      frames: 0,
      activeSeconds: 0,
      interval: 0,
      interrupted: this.status?.interrupted ?? false,
    };
  }

  release() {
    if (this.closed) return;
    this.closed = true;
    released = this.pending
      .then(async () => {
        // An unexpected exit leaves the draft and master for library recovery.
        if (this.id) await this.native.stopRecording().catch(() => {});
        await this.native.stopPreview();
      })
      .catch(() => {});
  }
}
