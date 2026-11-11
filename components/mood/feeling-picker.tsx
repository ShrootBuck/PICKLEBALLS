"use client";

import { Check, Search, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Toggle } from "@/components/ui/toggle";
import {
  expandFeeling,
  type FeelingExpansions,
  searchFeelings,
  visibleFeelings,
} from "@/lib/feelings";

export type FeelingPickerState = {
  expansions: FeelingExpansions;
  query: string;
};

export function newFeelingPickerState(): FeelingPickerState {
  return { expansions: {}, query: "" };
}

export function FeelingPicker({
  base,
  chosen,
  onToggle,
  state,
  onStateChange,
}: {
  base: readonly string[];
  chosen: readonly string[];
  onToggle: (word: string) => void;
  state: FeelingPickerState;
  onStateChange: (state: FeelingPickerState) => void;
}) {
  const [announcement, setAnnouncement] = useState("");
  const searchId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const searching = Boolean(state.query.trim());
  const visible = searching
    ? searchFeelings(state.query).map(({ word }) => ({
        word,
        suggested: false,
      }))
    : visibleFeelings(base, chosen, state.expansions);

  function toggle(word: string) {
    if (!chosen.includes(word)) {
      const expansions = expandFeeling(word, base, chosen, state.expansions);
      if (expansions !== state.expansions) {
        onStateChange({ ...state, expansions });
        const added = expansions[word] ?? [];
        setAnnouncement(
          added.length && !searching
            ? `${word} selected. Related words added after it: ${added.join(", ")}.`
            : `${word} selected.`,
        );
      } else setAnnouncement(`${word} selected.`);
    } else setAnnouncement(`${word} removed.`);
    onToggle(word);
  }

  return (
    <FieldSet>
      <FieldLegend className="sr-only">Feelings</FieldLegend>
      <Field>
        <FieldLabel htmlFor={searchId} className="sr-only">
          Search feelings
        </FieldLabel>
        <InputGroup className="mood-feeling-search">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            id={searchId}
            type="search"
            placeholder="Search all feelings"
            value={state.query}
            onChange={(event) =>
              onStateChange({ ...state, query: event.target.value })
            }
            aria-describedby={`${searchId}-description`}
            autoComplete="off"
          />
          {state.query && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-sm"
                aria-label="Clear search"
                onClick={() => {
                  onStateChange({ ...state, query: "" });
                  inputRef.current?.focus();
                }}
              >
                <X aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <FieldDescription id={`${searchId}-description`}>
          {searching
            ? "Search includes every mood, not just your slider setting."
            : "Tap a feeling to see related words, or search for your own."}
        </FieldDescription>
      </Field>
      {searching && (
        <output className="sr-only">{visible.length} matching feelings.</output>
      )}
      {searching && visible.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No matching feelings</EmptyTitle>
            <EmptyDescription>
              Try another word or clear your search to return to suggestions.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <div className="mood-chips">
        {visible.map(({ word, suggested }) => (
          <Toggle
            key={word}
            className="mood-chip mood-word-chip"
            data-suggested={suggested || undefined}
            pressed={chosen.includes(word)}
            onPressedChange={() => toggle(word)}
          >
            <span className="mood-chip-label">{word}</span>
            <Check className="mood-chip-check" aria-hidden="true" />
          </Toggle>
        ))}
      </div>
      <output className="sr-only">{announcement}</output>
    </FieldSet>
  );
}
