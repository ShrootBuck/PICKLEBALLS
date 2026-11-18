import { expect, test } from "bun:test";
import {
  createDemoCircle,
  selectedTask,
  taskStatus,
  updateDemoCircle,
} from "../lib/reviewer-demo";

test("a new task needs its owner's proof and another member's verdict", () => {
  let circle = createDemoCircle();
  circle = updateDemoCircle(circle, {
    type: "create",
    title: "  Study color  ",
  });
  expect(selectedTask(circle).title).toBe("Study color");
  const approved = {
    type: "review",
    decision: "approved",
    note: "Lighting looks good.",
  } as const;
  expect(updateDemoCircle(circle, approved)).toBe(circle);
  circle = updateDemoCircle(circle, { type: "proof", note: "Sample attached" });
  expect(updateDemoCircle(circle, approved)).toBe(circle);
  circle = updateDemoCircle(circle, { type: "switch" });
  expect(
    updateDemoCircle(circle, { type: "proof", note: "Foreign proof" }),
  ).toBe(circle);
  expect(updateDemoCircle(circle, { ...approved, note: " " })).toBe(circle);
  circle = updateDemoCircle(circle, approved);
  expect(taskStatus(selectedTask(circle))).toBe("Verified");
  expect(selectedTask(circle).review?.author).toBe("Riley");
  expect(createDemoCircle().tasks).toHaveLength(2);
});

test("a challenged sample can be resubmitted and verified", () => {
  let circle = createDemoCircle();
  circle = updateDemoCircle(circle, {
    type: "review",
    decision: "challenged",
    note: "Show the lighting change.",
  });
  expect(taskStatus(selectedTask(circle))).toBe("Challenged");
  circle = updateDemoCircle(circle, { type: "switch" });
  circle = updateDemoCircle(circle, { type: "proof", note: "Added lighting." });
  expect(selectedTask(circle).review).toBe(null);
  circle = updateDemoCircle(circle, { type: "switch" });
  circle = updateDemoCircle(circle, {
    type: "review",
    decision: "approved",
    note: "Looks good.",
  });
  expect(taskStatus(selectedTask(circle))).toBe("Verified");
});
