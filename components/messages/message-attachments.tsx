"use client";

import { Download, FileIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { MediaGallery } from "@/components/media/media-gallery";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { fileSize } from "@/lib/message-file-policy";

function MessageFile({ id }: { id: string }) {
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/media/${id}?metadata=1`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (response.ok) setFile(await response.json());
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  return (
    <Attachment className="w-full" state="done">
      <AttachmentMedia>
        <FileIcon />
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle title={file?.name}>
          {file?.name ?? "File attachment"}
        </AttachmentTitle>
        <AttachmentDescription>
          {file ? fileSize(file.size) : "Download file"}
        </AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction
          nativeButton={false}
          render={
            <a
              href={`/api/media/${id}`}
              download={file?.name ?? "attachment"}
              aria-label={`Download ${file?.name ?? "file"}`}
            >
              <Download />
            </a>
          }
          aria-label={`Download ${file?.name ?? "file"}`}
        >
          <Download />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  );
}
export function MessageAttachments({ ids }: { ids: string[] }) {
  const media = ids.filter((id) => !id.startsWith("f_"));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {media.length > 0 && <MediaGallery ids={media} compact />}
      {ids
        .filter((id) => id.startsWith("f_"))
        .map((id) => (
          <MessageFile key={id} id={id} />
        ))}
    </div>
  );
}
