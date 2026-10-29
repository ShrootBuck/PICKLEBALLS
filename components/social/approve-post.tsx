"use client";

import { Check, Gavel, MessageSquareWarning } from "lucide-react";
import { useId, useState } from "react";
import { MentionTextarea } from "@/components/mentions/mention-textarea";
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
  FieldTitle,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
  const [decision, setDecision] = useState<"APPROVED" | "CHALLENGED">(
    "APPROVED",
  );
  const [confirmChallenge, setConfirmChallenge] = useState(false);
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
        setConfirmChallenge(false);
        setOpen(value);
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>
        <Gavel data-icon="inline-start" />
        Review post
      </DialogTrigger>
      <DialogContent showCloseButton={!pending} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Review this post</DialogTitle>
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
            it. One challenge stops verification for this post.
          </DialogDescription>
        </DialogHeader>
        <PostBody post={snapshot} />
        <form
          id={`approve-${id}`}
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            if (!note.trim()) {
              setError(
                decision === "CHALLENGED"
                  ? "Explain what is missing before challenging."
                  : "Add a comment before approving.",
              );
              return;
            }
            if (decision === "CHALLENGED" && !confirmChallenge) {
              setConfirmChallenge(true);
              return;
            }
            setPending(true);
            setError(null);
            try {
              const response = await appFetch("/api/post-reviews", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  decision,
                  kind: snapshot.kind,
                  id: snapshot.id,
                  revision: snapshot.approvalRevision,
                  note: note.trim(),
                }),
              });
              const result = await response.json();
              if (!response.ok)
                throw new Error(result.error ?? "Could not save your review.");
              onApproved(result);
              setOpen(false);
              setNote("");
              setDecision("APPROVED");
              setConfirmChallenge(false);
              toast.add({
                title:
                  result.reviewStatus === "CHALLENGED"
                    ? "Post challenged."
                    : result.reviewStatus === "APPROVED"
                      ? "Post verified."
                      : "Approval saved. Waiting for more approvals.",
                type: decision === "CHALLENGED" ? "warning" : "success",
              });
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : "Could not save your review. Try again.",
              );
            } finally {
              setPending(false);
            }
          }}
        >
          <FieldGroup>
            <Field orientation="responsive">
              <FieldTitle id={`decision-${id}`}>Verdict</FieldTitle>
              <ToggleGroup
                disabled={pending}
                value={[decision]}
                onValueChange={(value) => {
                  if (!value[0]) return;
                  setDecision(value[0] as typeof decision);
                  setConfirmChallenge(false);
                  setError(null);
                }}
                aria-labelledby={`decision-${id}`}
                variant="outline"
                spacing={2}
                className="w-full"
              >
                <ToggleGroupItem
                  value="APPROVED"
                  data-tone="success"
                  className="flex-1"
                >
                  <Check /> Approve
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="CHALLENGED"
                  data-tone="destructive"
                  className="flex-1"
                >
                  <MessageSquareWarning /> Challenge
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor={`approve-note-${id}`}>
                {decision === "CHALLENGED"
                  ? "Reason (required)"
                  : "Comment (required)"}
              </FieldLabel>
              <MentionTextarea
                id={`approve-note-${id}`}
                value={note}
                onValueChange={(value) => {
                  setNote(value);
                  setConfirmChallenge(false);
                  setError(null);
                }}
                maxLength={500}
                required
                disabled={pending}
                placeholder={
                  decision === "CHALLENGED"
                    ? "What is missing or incorrect?"
                    : "Add a comment with your approval"
                }
              />
              <FieldDescription>
                {decision === "CHALLENGED"
                  ? "Your reason appears in the discussion. The post stays in history as challenged."
                  : "Your comment appears in the post's discussion."}
              </FieldDescription>
            </Field>
            {confirmChallenge && decision === "CHALLENGED" && (
              <Alert>
                <MessageSquareWarning />
                <AlertDescription>
                  This stops verification and removes the post from the review
                  queue. Confirm your challenge below.
                </AlertDescription>
              </Alert>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button
            type="submit"
            form={`approve-${id}`}
            disabled={pending}
            variant={decision === "CHALLENGED" ? "destructive" : "default"}
          >
            {pending ? (
              <Spinner data-icon="inline-start" />
            ) : decision === "CHALLENGED" ? (
              <MessageSquareWarning data-icon="inline-start" />
            ) : (
              <Check data-icon="inline-start" />
            )}
            {pending
              ? "Saving review..."
              : decision === "CHALLENGED"
                ? confirmChallenge
                  ? "Confirm challenge"
                  : "Challenge it"
                : "Approve"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
