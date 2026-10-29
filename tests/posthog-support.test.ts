import { afterAll, expect, mock, test } from "bun:test";
import { analyticsProperties, sanitizeUrl } from "@/lib/analytics/shared";
import { supportMoved } from "@/lib/support-retired";

mock.module("server-only", () => ({}));
const { supportIdentityHash } = await import("@/lib/posthog-support-server");
const saved = {
  secret: process.env.POSTHOG_SUPPORT_IDENTITY_SECRET,
  test: process.env.PB_TEST_DATABASE,
};
afterAll(() => {
  if (saved.secret === undefined)
    delete process.env.POSTHOG_SUPPORT_IDENTITY_SECRET;
  else process.env.POSTHOG_SUPPORT_IDENTITY_SECRET = saved.secret;
  if (saved.test === undefined) delete process.env.PB_TEST_DATABASE;
  else process.env.PB_TEST_DATABASE = saved.test;
});
test("Support signs an authenticated identity with HMAC-SHA256 and stays disabled in fixtures", () => {
  delete process.env.PB_TEST_DATABASE;
  process.env.POSTHOG_SUPPORT_IDENTITY_SECRET = "key";
  expect(
    supportIdentityHash("The quick brown fox jumps over the lazy dog"),
  ).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  expect(supportIdentityHash("alice")).not.toBe(supportIdentityHash("bob"));
  expect(supportIdentityHash(undefined)).toBeNull();
  process.env.PB_TEST_DATABASE = "true";
  expect(supportIdentityHash("alice")).toBeNull();
  delete process.env.PB_TEST_DATABASE;
  delete process.env.POSTHOG_SUPPORT_IDENTITY_SECRET;
  expect(supportIdentityHash("alice")).toBeNull();
});
test("ticket access credentials are excluded from telemetry", () => {
  expect(
    analyticsProperties({
      identity_hash: "private",
      identityHash: "private",
      widget_session_id: "private",
      message: "Need help",
    }),
  ).toEqual({
    identity_hash: "[redacted]",
    identityHash: "[redacted]",
    widget_session_id: "[redacted]",
    message: "Need help",
  });
  expect(
    sanitizeUrl(
      "/ingest/api/conversations/v1/widget/tickets?identity_hash=private&widget_session_id=private&limit=20",
    ),
  ).toBe("/ingest/api/conversations/v1/widget/tickets?limit=20");
});
test("retired native forms fail explicitly so an old tab keeps its draft", async () => {
  const response = supportMoved();
  expect(response.status).toBe(410);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({
    url: "/help",
    error: expect.stringContaining("Copy your draft"),
  });
});
