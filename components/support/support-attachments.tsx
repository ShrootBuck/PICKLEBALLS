"use client";
import { ImagePlus, Loader2, X } from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState } from "react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supportFetch } from "@/lib/support-client";
import {
  type SupportAttachment,
  supportFileBytes,
  supportFileCount,
} from "@/lib/support-types";
import { useDeploymentBlocker } from "@/lib/use-deployment-blocker";

export function SupportAttachments({
  files,
  onChange,
  disabled,
  onUploading,
}: {
  files: SupportAttachment[];
  onChange: (files: SupportAttachment[]) => void;
  disabled: boolean;
  onUploading: (value: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [uploading, setUploading] = useState(false);
  useDeploymentBlocker(uploading);
  const [error, setError] = useState("");
  async function upload(selected: File[]) {
    if (selected.length + files.length > supportFileCount) {
      setError("Attach up to three screenshots.");
      return;
    }
    if (
      selected.some(
        (file) =>
          !file.type.startsWith("image/") ||
          !file.size ||
          file.size > supportFileBytes,
      )
    ) {
      setError("Choose PNG, JPEG, WebP, or HEIC images up to 5 MB each.");
      return;
    }
    setError("");
    setUploading(true);
    onUploading(true);
    const next = [...files];
    try {
      for (const file of selected) {
        next.push(
          await supportFetch<SupportAttachment>("/api/support/attachments", {
            method: "POST",
            headers: {
              "content-type": file.type,
              "x-file-name": encodeURIComponent(file.name),
            },
            body: file,
          }),
        );
        onChange([...next]);
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Screenshot upload failed. Choose it again to retry.",
      );
    } finally {
      setUploading(false);
      onUploading(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {files.length > 0 && (
        <AttachmentGroup>
          {files.map((file) => (
            <Attachment key={file.id} size="sm">
              <AttachmentMedia variant="image">
                <Image
                  src={`/api/support/attachments/${file.id}`}
                  alt=""
                  width={64}
                  height={64}
                  unoptimized
                />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{file.name}</AttachmentTitle>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  disabled={disabled || uploading}
                  aria-label={`Remove ${file.name}`}
                  onClick={() =>
                    onChange(files.filter((item) => item.id !== file.id))
                  }
                >
                  <X />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>
          ))}
        </AttachmentGroup>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={input}
          id={id}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
          multiple
          className="sr-only"
          tabIndex={-1}
          onChange={(event) =>
            void upload(Array.from(event.target.files ?? []))
          }
          disabled={disabled || uploading}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => input.current?.click()}
          disabled={disabled || uploading || files.length >= supportFileCount}
        >
          {uploading ? (
            <Loader2 data-icon="inline-start" className="animate-spin" />
          ) : (
            <ImagePlus data-icon="inline-start" />
          )}{" "}
          {uploading ? "Uploading…" : "Attach screenshots"}
        </Button>
        <span className="text-xs text-muted-foreground">
          Up to 3 images, 5 MB each
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function SupportMessageAttachments({
  files,
}: {
  files: SupportAttachment[];
}) {
  if (!files.length) return null;
  return (
    <AttachmentGroup>
      {files.map((file) => (
        <Attachment key={file.id} size="sm">
          <AttachmentMedia variant="image">
            <Image
              src={`/api/support/attachments/${file.id}`}
              alt=""
              width={64}
              height={64}
              unoptimized
            />
          </AttachmentMedia>
          <AttachmentContent>
            <a
              href={`/api/support/attachments/${file.id}`}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              <AttachmentTitle>{file.name}</AttachmentTitle>
            </a>
          </AttachmentContent>
        </Attachment>
      ))}
    </AttachmentGroup>
  );
}
