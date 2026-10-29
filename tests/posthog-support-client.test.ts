import { afterEach, expect, mock, test } from "bun:test";

const calls: unknown[][] = [];
let enabled = true;
mock.module("@/lib/analytics/client", () => ({
  initializeAnalytics: () => enabled,
  posthog: {
    setIdentity: (...args: unknown[]) => calls.push(["identity", ...args]),
    clearIdentity: () => calls.push(["clear"]),
    conversations: {
      isAvailable: () => true,
      isVisible: () => true,
      show: () => calls.push(["show"]),
      hide: () => calls.push(["hide"]),
    },
  },
}));
const { activateSupportWidget } = await import("@/lib/posthog-support-client");
afterEach(() => {
  enabled = true;
  calls.length = 0;
});
test("account changes discard verified identity before connecting the next account", () => {
  const disconnect = activateSupportWidget("alice", "alice-signature");
  expect(calls).toEqual([["identity", "alice", "alice-signature"], ["hide"]]);
  disconnect();
  const disconnectNext = activateSupportWidget("bob", "bob-signature");
  expect(calls.slice(2)).toEqual([
    ["hide"],
    ["clear"],
    ["identity", "bob", "bob-signature"],
    ["hide"],
  ]);
  disconnectNext();
});
test("guest sessions clear verified identity and disabled fixtures do not start support", () => {
  const disconnect = activateSupportWidget();
  expect(calls).toEqual([["clear"], ["hide"]]);
  disconnect();
  calls.length = 0;
  enabled = false;
  activateSupportWidget("alice", "signature")();
  expect(calls).toEqual([]);
  enabled = true;
  activateSupportWidget("alice", null)();
  expect(calls).toEqual([]);
});
