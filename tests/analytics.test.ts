import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  analyticsContext,
  setAnalyticsActor,
  setAnalyticsInput,
} from "@/lib/analytics/context";
import { mutationEvent, mutationEvents } from "@/lib/analytics/events";
import {
  analyticsEnabled,
  analyticsProperties,
  redactSecrets,
  sanitizeUrl,
} from "@/lib/analytics/shared";

describe("analytics collection boundaries", () => {
  test("keeps product content and token counts but strips credentials recursively", () => {
    expect(
      analyticsProperties({
        text: "My new task",
        email: "person@example.com",
        password: "secret",
        nested: { accessToken: "access", cookie: "session", p256dh: "key" },
        $ai_input_tokens: 123,
        $ai_output_tokens: 45,
      }),
    ).toEqual({
      text: "My new task",
      email: "person@example.com",
      password: "[redacted]",
      nested: {
        accessToken: "[redacted]",
        cookie: "[redacted]",
        p256dh: "[redacted]",
      },
      $ai_input_tokens: 123,
      $ai_output_tokens: 45,
    });
    expect(redactSecrets("Authorization: Bearer abc123")).not.toContain(
      "abc123",
    );
    expect(redactSecrets('{"access_token":"abc123"}')).not.toContain("abc123");
    expect(redactSecrets("DB postgres://alice:private@db:5432/app")).toBe(
      "DB postgres://[redacted]",
    );
  });
  test("removes authentication links while preserving ordinary attribution", () => {
    expect(
      sanitizeUrl(
        "https://pickle-balls.com/join/secret?token=abc&code=def&state=ghi&utm_source=discord#token",
      ),
    ).toBe("https://pickle-balls.com/join/[redacted]?utm_source=discord");
    expect(sanitizeUrl("/feed?circle=abc")).toBe("/feed?circle=abc");
  });
  test("bounds cyclic, binary, and oversized content", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => JSON.stringify(analyticsProperties(cycle))).not.toThrow();
    expect(
      analyticsProperties({
        binary: new Uint8Array(10),
        text: "a".repeat(10000),
      }),
    ).toEqual({ binary: "[binary]", text: "a".repeat(8000) });
  });
  test("test fixtures cannot send production events", () => {
    expect(analyticsEnabled("production", "true", "disposable-docker")).toBe(
      false,
    );
    expect(analyticsEnabled("development", undefined, undefined)).toBe(false);
    expect(analyticsEnabled("production", "false", undefined)).toBe(false);
    expect(analyticsEnabled("production", "true", undefined)).toBe(true);
  });
  test("request identities remain isolated through concurrent async work", async () => {
    const results = await Promise.all(
      ["alice", "bob"].map((userId) =>
        analyticsContext.run({}, async () => {
          setAnalyticsActor({ id: userId }, `circle-${userId}`);
          setAnalyticsInput({ body: userId });
          await new Promise((resolve) => setTimeout(resolve, 5));
          return analyticsContext.getStore();
        }),
      ),
    );
    expect(results.map((r) => r?.userId)).toEqual(["alice", "bob"]);
    expect(results.map((r) => r?.circleId)).toEqual([
      "circle-alice",
      "circle-bob",
    ]);
    expect(analyticsContext.getStore()).toBeUndefined();
  });
  test("every mutation has a named event; reads and typing aren't product conversions", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(join(dir, entry.name))
          : entry.name === "route.ts"
            ? [join(dir, entry.name)]
            : [],
      );
    for (const file of walk("app/api")) {
      if (file.includes("/auth/") || file.includes("/cron/")) continue;
      const route = file.slice(3, -"/route.ts".length);
      const source = readFileSync(file, "utf8");
      for (const [, method] of source.matchAll(
        /export const (POST|PUT|PATCH|DELETE)/g,
      )) {
        if (route.endsWith("/typing")) continue;
        expect(
          mutationEvents[`${method} ${route}`],
          `${method} ${route}`,
        ).toBeDefined();
      }
    }
    expect(mutationEvent("GET", "/api/feed")).toBeNull();
    expect(mutationEvent("POST", "/api/messages/[id]/typing")).toBeNull();
  });
});
