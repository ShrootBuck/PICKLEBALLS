import { type ReactNode, useEffect, useState } from "react";
import { View } from "react-native";
import type { SocialTask } from "../../../lib/social-types";
import { type useAction, useApp } from "../data/state";
import { c, Field, T } from "../ui/kit";
import {
  ComposerMedia,
  Previews,
  UploadProgress,
  useComposerMedia,
} from "./composer-media";
import { ComposerSheet } from "./composer-sheet";

export function ProofComposer({
  task,
  close,
  action,
  back,
  children,
}: {
  task: SocialTask;
  close: () => void;
  back?: () => void;
  action: ReturnType<typeof useAction>;
  children: ReactNode;
}) {
  const { drafts, circle } = useApp();
  const key = JSON.stringify([circle?.id, task.id, task.proof?.id]);
  const [draft] = useState(() => drafts?.proofs.get(key));
  // The open composer owns the picker copies until it closes or posts.
  // Editing or deleting the task can also unmount it and release those copies.
  useEffect(() => {
    drafts?.proofs.delete(key);
  }, [drafts, key]);
  const [details, setDetails] = useState(draft?.details ?? false);
  const [note, setNote] = useState(draft?.note ?? "");
  const media = useComposerMedia(draft?.items);
  const count = media.items.length;
  const busy = action.busy || media.picking;
  function leave(exit: () => void) {
    if (count || note)
      drafts?.proofs.set(key, { details, note, items: media.keepForDraft() });
    exit();
  }
  function post() {
    if (!details) return setDetails(true);
    void action.run(async () => {
      const mediaIds = await media.upload();
      await action.mutate(`/api/commitments/${task.id}/proof`, "POST", {
        mediaIds,
        note,
      });
      close();
    });
  }
  return (
    <ComposerSheet
      title={task.proof ? "Another look. Better proof." : "Show the work"}
      description={task.title}
      steps={["Proof", "Caption"]}
      step={details ? 1 : 0}
      close={() => leave(close)}
      back={details ? () => setDetails(false) : () => leave(back ?? close)}
      next={post}
      label={details ? (action.busy ? "Posting proof…" : "Post proof") : "Next"}
      busy={busy}
      error={action.error}
      final={details}
      disabled={!count}
      selected={<UploadProgress media={media} />}
    >
      {details ? (
        <>
          <Field
            label="Add a caption (optional)"
            multiline
            editable={!busy}
            maxLength={500}
            placeholder="A little context for your friends…"
            value={note}
            onChangeText={setNote}
            style={{ minHeight: 120 }}
          />
          <T color={c.muted}>
            {count} {count === 1 ? "attachment" : "attachments"} ready to post.
          </T>
          <Previews media={media} />
        </>
      ) : (
        <>
          <ComposerMedia media={media} busy={busy} task={task} />
          <View pointerEvents={busy ? "none" : "auto"} style={{ gap: 12 }}>
            {children}
          </View>
        </>
      )}
    </ComposerSheet>
  );
}
