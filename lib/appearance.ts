import { z } from "zod";

export const primaryColors = {
  neutral: "Neutral",
  pink: "Pink",
  fuchsia: "Fuchsia",
  violet: "Violet",
  indigo: "Indigo",
  blue: "Blue",
  cyan: "Cyan",
  teal: "Teal",
  mint: "Mint",
  green: "Green",
  lime: "Lime",
  yellow: "Yellow",
  amber: "Amber",
  orange: "Orange",
  coral: "Coral",
  red: "Red",
} as const;

export type SolidPrimaryColor = keyof typeof primaryColors;
export type PrimaryColor = SolidPrimaryColor | "rainbow";
export const primaryColorSchema = z.enum([
  "rainbow",
  ...(Object.keys(primaryColors) as SolidPrimaryColor[]),
]);
export const appearanceSchema = z
  .object({ primaryColor: primaryColorSchema })
  .strict();

export function parsePrimaryColor(value: unknown): PrimaryColor {
  const result = primaryColorSchema.safeParse(value);
  return result.success ? result.data : "neutral";
}
