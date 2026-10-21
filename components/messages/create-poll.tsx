"use client";

import { ChartNoAxesColumnIncreasing, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { useMessages } from "@/components/messages/message-provider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { messagePollSchema } from "@/lib/message-poll-types";

export function CreatePoll({
  conversationId,
  onSend,
}: {
  conversationId: string;
  onSend: () => void;
}) {
  const { store, ready } = useMessages();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState([
    { key: 0, value: "" },
    { key: 1, value: "" },
  ]);
  const [multiple, setMultiple] = useState(false);
  const [error, setError] = useState("");
  const [nextKey, setNextKey] = useState(2);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="dm-attach"
            disabled={!ready}
            aria-label="Create poll"
            title="Create poll"
          />
        }
      >
        <ChartNoAxesColumnIncreasing />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create poll</DialogTitle>
          <DialogDescription>
            Ask your circle. Everyone can see who voted.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            // This dialog is portaled out of the message composer's form.
            event.stopPropagation();
            const parsed = messagePollSchema.safeParse({
              question,
              options: options.map((option) => option.value),
              multiple,
            });
            if (!parsed.success) {
              setError(
                "Add a question and 2 to 10 different, nonempty options.",
              );
              return;
            }
            if (!store.enqueuePoll(conversationId, parsed.data)) return;
            setQuestion("");
            setOptions([
              { key: 0, value: "" },
              { key: 1, value: "" },
            ]);
            setNextKey(2);
            setMultiple(false);
            setError("");
            setOpen(false);
            onSend();
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-question`}>Question</FieldLabel>
              <Input
                id={`${id}-question`}
                maxLength={280}
                required
                placeholder="When should we study?"
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  setError("");
                }}
              />
            </Field>
            <div className="flex flex-col gap-3">
              {options.map((option, index) => (
                <Field key={option.key}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor={`${id}-${option.key}`}>
                      Option {index + 1}
                    </FieldLabel>
                    {options.length > 2 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove option ${index + 1}`}
                        onClick={() => {
                          setOptions(
                            options.filter((item) => item.key !== option.key),
                          );
                          setError("");
                        }}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                  <Input
                    id={`${id}-${option.key}`}
                    maxLength={100}
                    required
                    value={option.value}
                    onChange={(event) => {
                      setOptions(
                        options.map((item) =>
                          item.key === option.key
                            ? { ...item, value: event.target.value }
                            : item,
                        ),
                      );
                      setError("");
                    }}
                  />
                </Field>
              ))}
              {options.length < 10 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOptions([...options, { key: nextKey, value: "" }]);
                    setNextKey(nextKey + 1);
                  }}
                >
                  <Plus data-icon="inline-start" />
                  Add option
                </Button>
              )}
            </div>
            <Field orientation="horizontal">
              <Checkbox
                id={`${id}-multiple`}
                checked={multiple}
                onCheckedChange={setMultiple}
              />
              <FieldLabel htmlFor={`${id}-multiple`}>
                Allow multiple answers
              </FieldLabel>
            </Field>
            <FieldDescription>
              People can change or remove their votes until you close the poll.
            </FieldDescription>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!ready}>
              Send poll
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
