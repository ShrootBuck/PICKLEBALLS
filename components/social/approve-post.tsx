"use client";

import { Check } from "lucide-react";
import { useId, useState } from "react";
import { PostBody } from "@/components/social/post-body";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { appFetch } from "@/lib/app-refresh";
import type { FeedPost, PostApprovalProgress } from "@/lib/social-types";

type ApprovablePost = Exclude<FeedPost, { kind: "proof" }>;

export function ApprovePost({
  post,
  onApproved,
}: {
  post: ApprovablePost;
  onApproved: (patch: Partial<PostApprovalProgress>) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Freeze the displayed evidence and revision together while the dialog is
  // open. A realtime replacement must not silently change what gets approved.
  const [snapshot, setSnapshot] = useState(post);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (pending) return;
        if (value) setSnapshot(post);
        setError(null);
        setOpen(value);
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>
        <Check data-icon="inline-start" />
        Approve post
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve this post</DialogTitle>
          <DialogDescription>
            {post.author.name}'s{" "}
            {post.kind === "check-in"
              ? "check-in"
              : post.kind === "screen-time"
                ? "screen-time post"
                : "streak update"}
            . {snapshot.requiredApprovals}{" "}
            {snapshot.requiredApprovals === 1
              ? "approval verifies"
              : "approvals verify"}{" "}
            it.
          </DialogDescription>
        </DialogHeader>
        <PostBody post={snapshot} />
        <form
          id={`approve-${id}`}
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            if (!note.trim()) {
              setError("Add a comment before approving.");
              return;
            }
            setPending(true);
            setError(null);
            try {
              const response = await appFetch("/api/post-approvals", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  kind: snapshot.kind,
                  id: snapshot.id,
                  revision: snapshot.approvalRevision,
                  note: note.trim(),
                }),
              });
              const result = await response.json();
              if (!response.ok)
                throw new Error(
                  result.error ?? "Could not save your approval.",
                );
              onApproved(result);
              setOpen(false);
              setNote("");
              toast.add({
                title:
                  result.reviewStatus === "APPROVED"
                    ? "Post verified."
                    : "Approval saved. Waiting for more approvals.",
                type: "success",
              });
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : "Could not save your approval. Try again.",
              );
            } finally {
              setPending(false);
            }
          }}
        >
          <FieldGroup>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor={`approve-note-${id}`}>
                Comment (required)
              </FieldLabel>
              <Textarea
                id={`approve-note-${id}`}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={500}
                required
                disabled={pending}
                placeholder="Add a comment with your approval"
              />
              <FieldDescription>
                Your comment appears in the post's discussion.
              </FieldDescription>
            </Field>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button type="submit" form={`approve-${id}`} disabled={pending}>
            {pending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Check data-icon="inline-start" />
            )}
            {pending ? "Saving approval..." : "Approve"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
