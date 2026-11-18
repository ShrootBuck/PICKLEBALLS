/** Catch explicit threats and targeted harassment before publishing. Reports cover context and media. */
export function allowedCommunityText(value: string) {
  const text = value
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .toLowerCase();
  return !/\b(?:kill\s+yourself|go\s+(?:die|hang\s+yourself)|(?:i(?:'|’)ll|i\s+will)\s+(?:kill|rape)\s+you)\b/iu.test(
    text,
  );
}
