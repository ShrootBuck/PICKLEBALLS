import { expect, test } from "bun:test";
import { bundleFrames } from "../src/data/observe-stack";

test("only known Hermes release bundle positions can leave the device", () => {
  const error = new Error("sensitive task title");
  error.stack = [
    "Error: sensitive task title",
    "    at privateName (address at /private/secret/main.jsbundle:1:12345)",
    "    at anotherName (address at index.android.bundle:1:45678)",
    "    at file:///private/proof.jpg:1:3",
    "    at open (https://private.example/api?token=secret:1:6)",
    "    at page (main.jsbundle?circle=private:1:8)",
    "a message mentioning main.jsbundle:1:42",
  ].join("\n");
  expect(bundleFrames(error)).toBe(
    "    at anonymous (main.jsbundle:1:12345)\n    at anonymous (index.android.bundle:1:45678)",
  );
});

test("unknown errors and development stacks send no stack", () => {
  expect(bundleFrames("private message")).toBeUndefined();
  expect(bundleFrames(new Error("private"))).toBeUndefined();
});
