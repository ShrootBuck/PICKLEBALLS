export const adFrameOrigin = "https://ads.pickle-balls.com";
export const fixtureAdFrameOrigin = "http://127.0.0.1:3317";

// Placement keys from the pickle-balls.com publisher account.
export const adUnits = {
  native: { key: "c4e2513b8025e5d49ae6e7f0ebba914c", width: 0, height: 0 },
  rectangle: {
    key: "613604b74e31ce89e7a5f25c83aa630c",
    width: 300,
    height: 250,
  },
  mobile: { key: "190bfa478365f1f08091dabdd5e39ae5", width: 320, height: 50 },
  leaderboard: {
    key: "ff6c5db325e0b9724d65855aae806bbb",
    width: 728,
    height: 90,
  },
} as const;
export type AdUnit = keyof typeof adUnits;

export function bannerForWidth(width: number): AdUnit | null {
  if (width >= 728) return "leaderboard";
  if (width >= 320) return "mobile";
  return width >= 300 ? "rectangle" : null;
}
