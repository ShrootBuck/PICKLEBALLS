import { expect, test } from "bun:test";
import { expo } from "../app.json";

test("the iOS Sleep release includes both HealthKit purpose strings and delivery entitlements", () => {
  const { entitlements, infoPlist } = expo.ios;
  expect(entitlements["com.apple.developer.healthkit"]).toBe(true);
  expect(
    entitlements["com.apple.developer.healthkit.background-delivery"],
  ).toBe(true);
  // Apple rejected a read-only build without the update string (ITMS-90683).
  expect(infoPlist.NSHealthShareUsageDescription).toMatch(/sleep/i);
  expect(infoPlist.NSHealthUpdateUsageDescription).toMatch(/sleep/i);
});
