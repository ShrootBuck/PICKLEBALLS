"use client";

import Image from "next/image";
import Link from "next/link";
import { useReducer, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createDemoCircle,
  demoCircleName,
  otherMember,
  selectedTask,
  taskStatus,
  updateDemoCircle,
} from "@/lib/reviewer-demo";
import proofPhoto from "@/mobile/assets/rose-glass.jpg";

export default function DemoPage() {
  const [circle, dispatch] = useReducer(
    updateDemoCircle,
    undefined,
    createDemoCircle,
  );
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(false);
  const task = selectedTask(circle);
  const mine = task.owner === circle.member;
  const canSubmit =
    mine && (!task.proof || task.review?.decision === "challenged");
  const canReview = !mine && task.proof && !task.review;
  function clearDraft() {
    setNote("");
    setPhoto(false);
  }
  return (
    <main className="public-brand mx-auto min-h-dvh max-w-5xl px-5 py-8 sm:px-10 sm:py-12">
      <div className="mb-8 flex items-center justify-between gap-3">
        <span className="social-wordmark">
          <span className="brand-symbol" aria-hidden="true">
            p.
          </span>{" "}
          Pickle Balls
        </span>
        <Link className="text-sm underline underline-offset-4" href="/sign-in">
          Exit demo
        </Link>
      </div>
      <header className="mb-8 space-y-2">
        <p className="landing-eyebrow">Demo circle</p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          {demoCircleName}
        </h1>
        <p className="max-w-xl text-sm text-muted-foreground">
          Try a task as Alex, then switch to Riley to review the proof. Your
          changes last until you leave this demo.
        </p>
      </header>
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="grid gap-5" aria-label="Circle tasks">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4">
            <strong>Viewing as {circle.member}</strong>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                clearDraft();
                setTitle("");
                dispatch({ type: "switch" });
              }}
            >
              Switch to {otherMember(circle.member)}
            </Button>
          </div>
          <form
            className="grid gap-3 rounded-xl border bg-card p-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim()) return;
              dispatch({ type: "create", title });
              setTitle("");
              clearDraft();
            }}
          >
            <label htmlFor="demo-title" className="font-medium">
              Create a task
            </label>
            <Input
              id="demo-title"
              value={title}
              placeholder="Task title"
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
            />
            <Button
              type="submit"
              className="justify-self-start"
              disabled={!title.trim()}
            >
              Create task
            </Button>
          </form>
          <div className="grid gap-2">
            <h2 className="font-semibold">Circle tasks</h2>
            {circle.tasks.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={task.id === item.id}
                className="cursor-pointer rounded-xl border bg-card p-4 text-left aria-pressed:border-primary"
                onClick={() => {
                  clearDraft();
                  dispatch({ type: "select", id: item.id });
                }}
              >
                <span className="block font-medium">{item.title}</span>
                <span className="text-xs text-muted-foreground">
                  {item.owner} · {taskStatus(item)}
                </span>
              </button>
            ))}
          </div>
        </section>
        <section
          className="grid gap-4 rounded-xl border bg-card p-5 sm:p-6"
          aria-label="Selected task"
        >
          <div>
            <p className="text-sm text-muted-foreground">
              {task.owner} · {taskStatus(task)}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight">
              {task.title}
            </h2>
          </div>
          {(task.proof || photo) && (
            <Image
              priority
              src={proofPhoto}
              alt="Sample proof: a study of translucent pink glass spheres"
              className="aspect-[16/8] w-full rounded-lg object-cover"
            />
          )}
          {!!task.proof?.note && <p>{task.proof.note}</p>}
          {task.review && (
            <div className="rounded-lg bg-muted p-3">
              <p className="font-medium">
                {task.review.author} {task.review.decision} this proof
              </p>
              <p className="text-sm">{task.review.note}</p>
            </div>
          )}
          {canSubmit && (
            <div className="grid gap-3">
              <Button
                variant="outline"
                className="justify-self-start"
                disabled={photo}
                onClick={() => setPhoto(true)}
              >
                {photo ? "Sample photo attached" : "Attach sample photo"}
              </Button>
              <label htmlFor="demo-note" className="text-sm">
                Proof note (optional)
              </label>
              <Textarea
                id="demo-note"
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <Button
                className="justify-self-start"
                disabled={!photo}
                onClick={() => {
                  dispatch({ type: "proof", note });
                  clearDraft();
                }}
              >
                Submit proof
              </Button>
            </div>
          )}
          {canReview && (
            <div className="grid gap-3">
              <label htmlFor="demo-verdict" className="text-sm">
                Your verdict
              </label>
              <Textarea
                id="demo-verdict"
                maxLength={500}
                value={note}
                placeholder="Explain your verdict"
                onChange={(event) => setNote(event.target.value)}
              />
              <div className="flex gap-2">
                {(["approved", "challenged"] as const).map((decision) => (
                  <Button
                    key={decision}
                    variant={decision === "approved" ? "default" : "outline"}
                    disabled={!note.trim()}
                    onClick={() => {
                      dispatch({ type: "review", decision, note });
                      clearDraft();
                    }}
                  >
                    {decision === "approved"
                      ? "Approve proof"
                      : "Challenge proof"}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {mine && task.proof && !task.review && (
            <p className="text-sm text-muted-foreground">
              Switch to {otherMember(circle.member)} to review this proof.
            </p>
          )}
          {!mine && !task.proof && (
            <p className="text-sm text-muted-foreground">
              Switch to {task.owner} to submit proof.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
