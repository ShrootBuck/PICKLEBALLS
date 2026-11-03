"use client";

import { ArrowUp, FileIcon, Film, Paperclip, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { MentionTextarea } from "@/components/mentions/mention-textarea";
import { CreatePoll } from "@/components/messages/create-poll";
import { useMessages } from "@/components/messages/message-provider";
import { useObjectUrls } from "@/components/messages/use-object-urls";
import { useTypingSender } from "@/components/messages/use-typing";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  fileSize,
  maxMessageFileBytes,
  maxMessageFiles,
} from "@/lib/message-file-policy";
import type { MessageDraft } from "@/lib/message-outbox";

const emptyDraft: MessageDraft = { body: "", files: [] };

export function MessageComposer({
  id,
  name,
  group,
  self = false,
  reply,
  onSend,
}: {
  id: string;
  name: string;
  group: boolean;
  self?: boolean;
  /** The message the draft replies to, when it is loaded in the thread. */
  reply: { name: string; preview: string } | null;
  onSend: () => void;
}) {
  const fieldId = useId();
  const typing = useTypingSender(id, !self);
  const { store, drafts, ready } = useMessages();
  const draft = drafts[id] ?? emptyDraft;
  const [error, setError] = useState("");
  const previews = useObjectUrls(draft.files);
  const input = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const canSend = ready && Boolean(draft.body.trim() || draft.files.length);
  // Choosing Reply moves straight to typing.
  useEffect(() => {
    if (draft.replyToId) textarea.current?.focus({ preventScroll: true });
  }, [draft.replyToId]);

  function change(next: Partial<MessageDraft>) {
    store.setDraft(id, {
      ...(store.getSnapshot().drafts[id] ?? emptyDraft),
      ...next,
    });
    setError("");
  }
  function addFiles(files: File[]) {
    if (!ready || !files.length) return;
    if (draft.files.length + files.length > maxMessageFiles) {
      setError("Attach up to 10 files at a time.");
      return;
    }
    if (
      files.some(
        (file) =>
          file.size === 0 ||
          file.size > maxMessageFileBytes ||
          file.name.length > 255,
      )
    ) {
      setError(
        "Each file must be nonempty and at most 1 GB, with a filename of up to 255 characters.",
      );
      return;
    }
    change({ files: [...draft.files, ...files] });
  }
  function send() {
    if (!ready || !store.enqueue(id)) return;
    typing.current.stop();
    setError("");
    // Focus synchronously while the keyboard gesture is still active on mobile.
    textarea.current?.focus({ preventScroll: true });
    onSend();
  }

  return (
    <form
      className="dm-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        addFiles(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files);
        if (files.length) {
          event.preventDefault();
          addFiles(files);
        }
      }}
    >
      {error && (
        <p role="alert" className="dm-compose-error">
          {error}
        </p>
      )}
      <Field data-invalid={Boolean(error)} className="dm-compose-field">
        <FieldLabel htmlFor={fieldId} className="sr-only">
          Message {name}
        </FieldLabel>
        <div className="dm-compose-box">
          {draft.replyToId && (
            <div className="dm-compose-reply">
              <p className="dm-compose-reply-text">
                <span className="dm-compose-reply-heading truncate">
                  Replying to{" "}
                  <span className="dm-compose-reply-name">
                    {reply?.name ?? "a message"}
                  </span>
                </span>
                {reply && (
                  <span className="dm-compose-reply-preview truncate">
                    {reply.preview}
                  </span>
                )}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Cancel reply"
                title="Cancel reply (Esc)"
                onClick={() => change({ replyToId: undefined })}
              >
                <X />
              </Button>
            </div>
          )}
          {draft.files.length > 0 && (
            <AttachmentGroup
              aria-label="Selected attachments"
              className="dm-compose-files"
            >
              {draft.files.map((file, index) => (
                <Attachment
                  key={`${index}-${file.name}`}
                  size="xs"
                  state="idle"
                  className="dm-compose-file-detail"
                  title={file.name}
                >
                  <AttachmentMedia variant="image">
                    {previews[index] ? (
                      // biome-ignore lint/performance/noImgElement: local attachment preview
                      <img src={previews[index]} alt="" />
                    ) : file.type.startsWith("video/") ? (
                      <Film />
                    ) : (
                      <FileIcon />
                    )}
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle>{file.name}</AttachmentTitle>
                    <AttachmentDescription>
                      {fileSize(file.size)}
                    </AttachmentDescription>
                  </AttachmentContent>
                  <AttachmentActions>
                    <AttachmentAction
                      aria-label={`Remove ${file.name}`}
                      onClick={() =>
                        change({
                          files: draft.files.filter((_, i) => i !== index),
                        })
                      }
                    >
                      <X />
                    </AttachmentAction>
                  </AttachmentActions>
                </Attachment>
              ))}
            </AttachmentGroup>
          )}
          {draft.files.length > 0 && (
            <p className="px-3 pt-1 text-xs text-muted-foreground">
              {draft.files.length} / 10 files · Up to 1 GB each
            </p>
          )}
          <div className="dm-compose-row">
            {group && <CreatePoll conversationId={id} onSend={onSend} />}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="dm-attach"
              disabled={!ready || draft.files.length >= maxMessageFiles}
              aria-label="Attach files"
              title="Attach up to 10 files, 1 GB each"
              onClick={() => input.current?.click()}
            >
              <Paperclip />
            </Button>
            <Input
              ref={input}
              className="sr-only"
              tabIndex={-1}
              type="file"
              disabled={!ready}
              multiple
              aria-label="Choose message attachments"
              onChange={(event) => {
                addFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <MentionTextarea
              conversationId={id}
              id={fieldId}
              ref={textarea}
              rows={1}
              enterKeyHint="send"
              maxLength={4000}
              className="dm-textarea"
              value={draft.body}
              disabled={!ready}
              aria-invalid={Boolean(error)}
              placeholder={
                self
                  ? "Write a note"
                  : group
                    ? "Message or ask @Zed"
                    : `Message ${name.split(" ")[0]}`
              }
              onValueChange={(body) => {
                change({ body });
                typing.current.change(body);
              }}
              onBlur={() => typing.current.stop()}
              onKeyDown={(event) => {
                if (event.key === "Escape" && draft.replyToId) {
                  event.preventDefault();
                  change({ replyToId: undefined });
                  return;
                }
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.nativeEvent.keyCode !== 229
                ) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            {draft.body.length > 3500 && (
              <span className="dm-compose-count" aria-live="polite">
                {4000 - draft.body.length}
                <span className="sr-only"> characters left</span>
              </span>
            )}
            <Button
              type="submit"
              size="icon-sm"
              className="dm-send"
              disabled={!canSend}
              aria-label="Send message"
              title="Send (Enter). Shift+Enter adds a new line."
              onPointerDown={(event) => event.preventDefault()}
            >
              <ArrowUp />
            </Button>
          </div>
        </div>
      </Field>
    </form>
  );
}
