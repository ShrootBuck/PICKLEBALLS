"use client";

import { type EmojiData, EmojiPicker } from "frimousse";
import { isEmojiSupported } from "is-emoji-supported";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isReactionEmoji } from "@/lib/reaction-emoji";
import { reactionEmojiData } from "@/lib/reaction-emoji-data";

let supportedData: EmojiData | undefined;
function resolveReactionEmojiData() {
  if (supportedData) return supportedData;
  // If canvas detection is unavailable, keep the catalog usable. This runs
  // once, only in the lazy client picker, and never restricts API validation.
  try {
    if (!isEmojiSupported("😀")) return reactionEmojiData;
    supportedData = {
      ...reactionEmojiData,
      emojis: reactionEmojiData.emojis
        .filter((entry) => isEmojiSupported(entry.emoji))
        .map((entry) => ({
          ...entry,
          skins: entry.skins
            ? (Object.fromEntries(
                Object.entries(entry.skins).map(([tone, emoji]) => [
                  tone,
                  isEmojiSupported(emoji) ? emoji : entry.emoji,
                ]),
              ) as typeof entry.skins)
            : undefined,
        })),
    };
  } catch {
    // Privacy settings may block canvas pixel reads.
    return reactionEmojiData;
  }
  return supportedData;
}

export default function ReactionPicker({
  onSelect,
  onBack,
  selected,
  disabled,
}: {
  onSelect: (emoji: string) => void;
  onBack: () => void;
  selected?: string;
  disabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Move focus out of the replaced quick menu without opening a phone's
    // keyboard before the user chooses to search.
    const target = window.matchMedia("(pointer: fine)").matches
      ? searchInput.current
      : backButton.current;
    target?.focus({ preventScroll: true });
  }, []);
  const pastedEmoji = search.trim();
  return (
    <EmojiPicker.Root
      className="dm-emoji-picker"
      columns={7}
      resolveEmojiData={resolveReactionEmojiData}
      onEmojiSelect={({ emoji }) => {
        if (!disabled) onSelect(emoji);
      }}
    >
      <div className="dm-emoji-picker-header">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to quick reactions"
          ref={backButton}
          onClick={onBack}
        >
          <ArrowLeft />
        </Button>
        <span className="flex-1 font-medium">Choose a reaction</span>
        <EmojiPicker.SkinToneSelector className="dm-emoji-tone" />
      </div>
      <EmojiPicker.Search
        ref={searchInput}
        className="dm-emoji-search"
        aria-label="Search emojis"
        placeholder="Search or paste an emoji"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {isReactionEmoji(pastedEmoji) && (
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() => onSelect(pastedEmoji)}
        >
          React {pastedEmoji}
        </Button>
      )}
      <EmojiPicker.Viewport className="dm-emoji-viewport">
        <EmojiPicker.Loading className="dm-emoji-empty">
          Loading emojis...
        </EmojiPicker.Loading>
        <EmojiPicker.Empty className="dm-emoji-empty">
          No emojis found. Try another search.
        </EmojiPicker.Empty>
        <EmojiPicker.List
          components={{
            CategoryHeader: ({ category, ...props }) => (
              <div {...props} className="dm-emoji-category">
                {category.label}
              </div>
            ),
            Emoji: ({ emoji, ...props }) => (
              <Button
                {...props}
                variant="plain"
                size="icon"
                className="dm-emoji-option"
                title={emoji.label}
                aria-pressed={selected === emoji.emoji}
                disabled={disabled}
              >
                {emoji.emoji}
              </Button>
            ),
          }}
        />
      </EmojiPicker.Viewport>
      <div className="dm-emoji-preview">
        <EmojiPicker.ActiveEmoji>
          {({ emoji }) =>
            emoji ? (
              <>
                {emoji.emoji} {emoji.label}
              </>
            ) : (
              "Pick the right reaction"
            )
          }
        </EmojiPicker.ActiveEmoji>
      </div>
    </EmojiPicker.Root>
  );
}
