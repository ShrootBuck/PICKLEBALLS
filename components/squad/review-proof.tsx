"use client";

import { Check, Gavel, MessageSquareWarning, Paperclip } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { MediaPicker } from "@/components/media/media-picker";
import {
  UploadStatus,
  useUploadStatus,
} from "@/components/media/upload-status";
import { MentionTextarea } from "@/components/mentions/mention-textarea";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { uploadMedia } from "@/lib/media-upload";

export function ReviewProof({
  proofId,
  taskTitle,
  requiredApprovals,
  onReviewed,
  evidence,
}: {
  proofId: string;
  taskTitle: string;
  evidence?: ReactNode;
  requiredApprovals: number;
  onReviewed?: (
    proofId: string,
    decision: "APPROVED" | "CHALLENGED",
    result: {
      proofStatus: "PENDING" | "APPROVED" | "CHALLENGED";
      approvalCount: number;
      requiredApprovals: number;
    },
  ) => void;
}) {
  const id = useId();
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [showAttachments, setShowAttachments] = useState(false);
  const [uploadStatus, setUploadStatus, uploadPercent] = useUploadStatus();
  const uploadedIds = useRef<string[] | null>(null);
  const [note, setNote] = useState("");
  const [noteInvalid, setNoteInvalid] = useState(false);
  const [decision, setDecision] = useState<"APPROVED" | "CHALLENGED">(
    "APPROVED",
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmChallenge, setConfirmChallenge] = useState(false);
  useEffect(() => {
    if (error || confirmChallenge)
      feedbackRef.current?.scrollIntoView({ block: "nearest" });
  }, [error, confirmChallenge]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!note.trim()) {
      setNoteInvalid(true);
      setError(
        decision === "CHALLENGED"
          ? "Explain what is missing before challenging proof."
          : "Say why it counts before approving proof.",
      );
      noteRef.current?.focus();
      return;
    }
    // Challenging sends the proof back to open. Make it a deliberate
    // two-click act instead of a single fat-finger.
    if (decision === "CHALLENGED" && !confirmChallenge) {
      setConfirmChallenge(true);
      return;
    }
    setPending(true);
    setError(null);
    setUploadStatus("");
    try {
      const mediaIds =
        uploadedIds.current ??
        (files.length ? await uploadMedia(files, setUploadStatus) : []);
      uploadedIds.current = mediaIds;
      const response = await appFetch(
        `/api/proofs/${proofId}/review${mediaIds.length ? "/media" : ""}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision, note: note.trim(), mediaIds }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(body.error ?? "Review failed.");
        setPending(false);
        return;
      }
      const { review } = await response.json();
      toast.add({
        title:
          decision === "APPROVED"
            ? review.proofStatus === "APPROVED"
              ? "Proof verified."
              : "Your approval is saved. Waiting for more approvals."
            : "Proof challenged.",
        type: decision === "APPROVED" ? "success" : "warning",
      });
      setOpen(false);
      setNote("");
      setFiles([]);
      setShowAttachments(false);
      uploadedIds.current = null;
      setDecision("APPROVED");
      setPending(false);
      setConfirmChallenge(false);
      // Remove the reviewed card immediately, then reconcile the board,
      // history, and counts with the committed server state.
      onReviewed?.(proofId, decision, review);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not save your review. Try again.",
      );
      setPending(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          setError(null);
          setNoteInvalid(false);
          setPending(false);
          setConfirmChallenge(false);
        }
      }}
    >
      <DialogTrigger
        render={<Button size="sm" className="touch-manipulation" />}
      >
        <Gavel data-icon="inline-start" /> Review proof
      </DialogTrigger>
      <DialogContent
        className="overflow-hidden p-0 sm:max-w-lg"
        showCloseButton={!pending}
      >
        <div className="flex min-h-0 max-h-[inherit] flex-col">
          <DialogHeader className="shrink-0 p-4 pr-12 pb-0 sm:p-6 sm:pr-14 sm:pb-0">
            <DialogTitle>Call it like it is</DialogTitle>
            <DialogDescription>
              {taskTitle}. {requiredApprovals}{" "}
              {requiredApprovals === 1
                ? "approval verifies"
                : "approvals verify"}{" "}
              it. One challenge sends it back to the grind.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={submit}
            id={`review-form-${id}`}
            aria-busy={pending}
            className="flex flex-1 flex-col gap-4 overflow-auto p-4 sm:p-6"
          >
            {evidence}
            <FieldGroup>
              <Field orientation="responsive">
                <FieldTitle id={`decision-${id}`}>Verdict</FieldTitle>
                <ToggleGroup
                  disabled={pending}
                  value={[decision]}
                  onValueChange={(value) => {
                    if (value[0]) {
                      setDecision(value[0] as typeof decision);
                      setNoteInvalid(false);
                      setError(null);
                      setConfirmChallenge(false);
                    }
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
              <Field data-invalid={noteInvalid} data-disabled={pending}>
                <FieldLabel htmlFor={`review-note-${id}`}>
                  {decision === "CHALLENGED"
                    ? "Reason (required)"
                    : "Comment (required)"}
                </FieldLabel>
                <MentionTextarea
                  ref={noteRef}
                  id={`review-note-${id}`}
                  name="note"
                  value={note}
                  onValueChange={(value) => {
                    setNote(value);
                    setNoteInvalid(false);
                    setError(null);
                    setConfirmChallenge(false);
                  }}
                  disabled={pending}
                  maxLength={500}
                  required
                  placeholder={
                    decision === "CHALLENGED"
                      ? "What is missing? Be specific, not just mean"
                      : "What makes this count?"
                  }
                  className="min-h-24"
                  aria-invalid={noteInvalid}
                  aria-describedby={
                    noteInvalid
                      ? `review-error-${id}`
                      : `review-note-help-${id}`
                  }
                />
                <FieldDescription id={`review-note-help-${id}`}>
                  {decision === "CHALLENGED"
                    ? "Say what is missing so they know what to fix. Your reason appears in the post’s comments."
                    : "Say why it counts. Your comment appears in the post’s discussion."}
                </FieldDescription>
              </Field>
              {showAttachments ? (
                <MediaPicker
                  files={files}
                  onChange={(next) => {
                    setFiles(next);
                    uploadedIds.current = null;
                    setConfirmChallenge(false);
                  }}
                  disabled={pending}
                />
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-fit"
                disabled={pending}
                onClick={() => setShowAttachments((value) => !value)}
                aria-expanded={showAttachments}
              >
                <Paperclip data-icon="inline-start" />
                {files.length ? `${files.length} attached` : "Attach"}
              </Button>
              {pending && uploadStatus ? (
                <UploadStatus status={uploadStatus} percent={uploadPercent} />
              ) : null}
            </FieldGroup>
            {confirmChallenge && decision === "CHALLENGED" ? (
              <Alert ref={feedbackRef}>
                <MessageSquareWarning />
                <AlertTitle>This sends it back to open. Sure?</AlertTitle>
              </Alert>
            ) : null}
            {error && (
              <Alert
                ref={feedbackRef}
                variant="destructive"
                id={`review-error-${id}`}
              >
                <AlertTitle>Review failed.</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </form>
          <DialogFooter className="mx-0 mb-0 shrink-0">
            <Button
              type="submit"
              form={`review-form-${id}`}
              disabled={pending}
              variant={decision === "CHALLENGED" ? "destructive" : "default"}
              size="lg"
              className="w-full touch-manipulation sm:w-fit"
            >
              {pending && <Spinner data-icon="inline-start" />}
              {pending
                ? "Saving verdict…"
                : decision === "CHALLENGED" && !confirmChallenge
                  ? "Challenge it"
                  : decision === "CHALLENGED"
                    ? "Confirm challenge"
                    : "Approve proof"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
