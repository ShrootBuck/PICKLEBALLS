import { expect, test } from "bun:test";
import { rewriteExpoSource } from "../scripts/expo-output.mjs";

test("Expo HTML identifies its baked release and keeps immutable asset URLs", () => {
  const commit = "a".repeat(40);
  const html = rewriteExpoSource(
    '<html lang="en"><script src="/_expo/entry.js"></script><img src="/assets/photo.jpg"></html>',
    true,
    commit,
  );
  expect(html).toContain(`data-dpl-id="${commit}"`);
  expect(html).toContain('/_next/static/expo/_expo/entry.js"');
  expect(html).toContain('/_next/static/expo/assets/photo.jpg"');
});

test("development output and non-HTML assets do not invent a release marker", () => {
  expect(rewriteExpoSource('<html lang="en">', true, undefined)).toBe(
    '<html lang="en">',
  );
  expect(rewriteExpoSource('<html lang="en">', true, '"unsafe')).toBe(
    '<html lang="en">',
  );
  expect(rewriteExpoSource('<html lang="en">', false, "a".repeat(40))).toBe(
    '<html lang="en">',
  );
});
