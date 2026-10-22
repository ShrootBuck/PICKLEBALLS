import emojiRegex from "emoji-regex";

// No global flag: repeated validation must not depend on RegExp.lastIndex.
const emojiPattern = new RegExp(`^(?:${emojiRegex().source})$`);

export function isReactionEmoji(value: string): boolean {
  // Postgres varchar counts Unicode code points, not UTF-16 code units.
  // Bound input before matching, including multi-person and flag sequences.
  return (
    value.length <= 32 &&
    [...value].length <= 16 &&
    emojiPattern.exec(value)?.[0] === value
  );
}
