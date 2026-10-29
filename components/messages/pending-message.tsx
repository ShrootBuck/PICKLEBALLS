"use client";

import { CircleAlert, FileIcon, Film } from "lucide-react";
import { useRef } from "react";
import { UploadStatus } from "@/components/media/upload-status";
import { MentionText } from "@/components/mentions/mention-text";
import { useMessages } from "@/components/messages/message-provider";
import { useObjectUrls } from "@/components/messages/use-object-urls";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import { Spinner } from "@/components/ui/spinner";
import type { ThreadPlacement } from "@/lib/direct-message-types";
import type { OutgoingMessage } from "@/lib/message-outbox";

export function PendingMessage({
  item,
  placement,
}: {
  item: OutgoingMessage;
  placement: ThreadPlacement;
}) {
  const { store } = useMessages();
  const previews = useObjectUrls(item.files);
  const picker = useRef<HTMLInputElement>(null);
  const needsFiles = Boolean(
    item.savedFiles?.length && !item.mediaIds && !item.files.length,
  );
  const failed = item.state === "failed";
  const attachments =
    item.files.length || item.mediaIds?.length || item.savedFiles?.length || 0;
  return (
    <Message
      align="end"
      className="dm-message"
      data-send-state={item.state}
      data-first={placement.first}
      data-last={placement.last}
    >
      <MessageContent className="dm-message-content">
        <div className="dm-bubble-row">
          <Bubble
            variant={failed ? "outline" : "default"}
            align="end"
            className="dm-bubble"
          >
            {attachments > 0 && (
              <div className="dm-part dm-pending-media">
                {item.files.length
                  ? item.files.map((file, index) => (
                      <span
                        key={`${index}-${file.name}`}
                        className="dm-pending-file"
                        title={file.name}
                      >
                        {previews[index] ? (
                          // biome-ignore lint/performance/noImgElement: local attachment preview
                          <img src={previews[index]} alt="" />
                        ) : file.type.startsWith("video/") ? (
                          <Film aria-hidden="true" />
                        ) : (
                          <FileIcon aria-hidden="true" />
                        )}
                        <span className="sr-only">{file.name}</span>
                      </span>
                    ))
                  : `${attachments} ${attachments === 1 ? "attachment" : "attachments"}`}
              </div>
            )}
            {item.body && (
              <BubbleContent className="dm-part">
                <p className="dm-text">
                  <MentionText>{item.body}</MentionText>
                </p>
              </BubbleContent>
            )}
          </Bubble>
        </div>
        <MessageFooter className="dm-receipt dm-send-status">
          <output aria-live="polite" data-failed={failed || undefined}>
            {item.state === "sending" && <Spinner />}
            {failed && <CircleAlert aria-hidden="true" />}
            {failed
              ? "Not sent"
              : item.state === "queued"
                ? "Waiting to send"
                : "Sending…"}
          </output>
          {failed && (
            <>
              <Button
                size="xs"
                variant="secondary"
                onClick={() =>
                  needsFiles
                    ? picker.current?.click()
                    : store.retry(item.clientId)
                }
              >
                {needsFiles ? "Reselect files to resume" : "Retry send"}
              </Button>
              <Input
                ref={picker}
                className="sr-only"
                type="file"
                multiple
                aria-label="Reselect original attachments"
                onChange={(event) => {
                  store.reattach(
                    item.clientId,
                    Array.from(event.target.files ?? []),
                  );
                  event.target.value = "";
                }}
              />
              <Button
                size="xs"
                variant="ghost"
                onClick={() => store.dismiss(item.clientId)}
              >
                Dismiss
              </Button>
            </>
          )}
        </MessageFooter>
        {failed ? (
          <p role="alert" className="dm-send-error">
            {item.status}
            {needsFiles && (
              <span className="block">
                {item.savedFiles?.map((file) => file.name).join(", ")}
              </span>
            )}
          </p>
        ) : (
          item.files.length > 0 &&
          item.state === "sending" && (
            <div className="dm-upload">
              <UploadStatus status={item.status} percent={item.percent} />
            </div>
          )
        )}
      </MessageContent>
    </Message>
  );
}
