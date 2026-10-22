import data from "emojibase-data/en/data.json";
import messages from "emojibase-data/en/messages.json";
import type { EmojiData, SkinTone } from "frimousse";
import { isReactionEmoji } from "@/lib/reaction-emoji";

const tones: Exclude<SkinTone, "none">[] = [
  "light",
  "medium-light",
  "medium",
  "medium-dark",
  "dark",
];

// Imported only by the lazy picker. Ship the catalog with the app so opening
// reactions never requires a third-party CDN or sends it the user's searches.
export const reactionEmojiData: EmojiData = {
  locale: "en",
  categories: messages.groups
    .filter((group) => group.key !== "component")
    .map((group) => ({ index: group.order, label: group.message })),
  skinTones: Object.fromEntries(
    messages.skinTones.map((tone) => [tone.key, tone.message]),
  ) as EmojiData["skinTones"],
  emojis: data.flatMap((entry) => {
    if (
      entry.group === undefined ||
      entry.group === 2 ||
      !isReactionEmoji(entry.emoji)
    )
      return [];
    const skins: NonNullable<EmojiData["emojis"][number]["skins"]> = {
      light: entry.emoji,
      "medium-light": entry.emoji,
      medium: entry.emoji,
      "medium-dark": entry.emoji,
      dark: entry.emoji,
    };
    const mixed: EmojiData["emojis"] = [];
    for (const skin of entry.skins ?? []) {
      if (!isReactionEmoji(skin.emoji)) continue;
      if (Array.isArray(skin.tone)) {
        mixed.push({
          emoji: skin.emoji,
          category: entry.group,
          label: skin.label,
          version: skin.version,
          tags: entry.tags ?? [],
        });
      } else if (skin.tone) {
        skins[tones[skin.tone - 1]] = skin.emoji;
      }
    }
    return [
      {
        emoji: entry.emoji,
        category: entry.group,
        label: entry.label,
        version: entry.version,
        tags: entry.tags ?? [],
        skins: entry.skins?.length ? skins : undefined,
      },
      ...mixed,
    ];
  }),
};
