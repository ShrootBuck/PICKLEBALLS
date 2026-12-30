import Slider from "@expo/ui/community/slider";
import { LinearGradient } from "expo-linear-gradient";
import {
  Check,
  type LucideIcon,
  Search,
  Shuffle,
  X,
} from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import {
  browseFeelings,
  expandFeeling,
  type FeelingExpansions,
  feelingPageSize,
  searchFeelings,
  visibleFeelings,
} from "../../../lib/feelings";
import {
  impactDetails,
  impacts,
  journalPrompts,
  moodLevelLabel,
  suggestedImpacts,
} from "../../../lib/mood";
import { useAction, useApp } from "../data/state";
import { alpha, c, IconButton, layout, mix, T } from "../ui/kit";
import {
  ComposerMedia,
  UploadProgress,
  useComposerMedia,
} from "./composer-media";
import { ComposerSheet } from "./composer-sheet";
import {
  impactIcons,
  MoodShape,
  MoodSummary,
  moodTint,
  spectrum,
} from "./mood-display";

function MoodScale({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const { height, width } = useWindowDimensions();
  const color = moodTint(value);
  const size = Math.min(240, width * 0.62, height * 0.3);
  const label = moodLevelLabel(value);
  return (
    <View
      style={{
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 22,
        paddingVertical: 8,
      }}
    >
      <MoodShape value={value} size={size} animate />
      <T
        weight="600"
        size={28}
        color={mix("#ffffff", color, 0.55)}
        style={{ textAlign: "center" }}
      >
        {label}
      </T>
      <View style={{ width: "100%", maxWidth: 420 }}>
        <View style={{ minHeight: 48, justifyContent: "center" }}>
          <LinearGradient
            pointerEvents="none"
            colors={spectrum}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{
              position: "absolute",
              height: 10,
              left: 0,
              right: 0,
              borderRadius: 8,
            }}
          />
          <Slider
            accessibilityLabel={`How pleasant or unpleasant you feel, ${label}`}
            minimumValue={-100}
            maximumValue={100}
            step={1}
            value={value}
            onValueChange={(v) => onChange(Math.round(v))}
            minimumTrackTintColor="transparent"
          />
        </View>
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <T size={13} color={c.muted}>
            Very unpleasant
          </T>
          <T size={13} color={c.muted}>
            Very pleasant
          </T>
        </View>
      </View>
    </View>
  );
}

function Chip({
  label,
  icon: Icon,
  color,
  selected,
  suggested,
  onPress,
  remove = false,
}: {
  label: string;
  icon?: LucideIcon;
  color: string;
  selected: boolean;
  suggested?: boolean;
  onPress: () => void;
  remove?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={remove ? `Remove ${label}` : label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          gap: 6,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: selected
            ? color
            : suggested
              ? alpha(color, 0.46)
              : c.edge,
          backgroundColor: selected
            ? alpha(color, 0.17)
            : suggested
              ? alpha(color, 0.065)
              : "#ffffff08",
          minHeight: remove ? 36 : 42,
          paddingHorizontal: 14,
          paddingVertical: 7,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      {Icon && <Icon size={16} color={selected ? color : c.muted} />}
      <T
        size={15}
        weight="500"
        color={selected ? mix("#ffffff", color, 0.35) : c.text}
      >
        {label}
      </T>
      {remove ? (
        <X size={14} color={color} />
      ) : selected ? (
        <Check size={15} strokeWidth={2.5} color={color} />
      ) : null}
    </Pressable>
  );
}

function toggle(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}

export function MoodComposer({ close }: { close: () => void }) {
  const action = useAction();
  const { circle, drafts } = useApp();
  const [draft] = useState(() => circle && drafts?.moods.get(circle.id));
  useEffect(() => {
    if (circle?.id) drafts?.moods.delete(circle.id);
  }, [drafts, circle?.id]);
  const media = useComposerMedia(draft?.items);
  const [step, setStep] = useState(draft?.step ?? 0);
  const [value, setValue] = useState(draft?.value ?? 0);
  const [feelings, setFeelings] = useState<string[]>(draft?.feelings ?? []);
  const [selected, setSelected] = useState<string[]>(draft?.selected ?? []);
  const [query, setQuery] = useState(draft?.query ?? "");
  const [expanded, setExpanded] = useState<FeelingExpansions>(
    draft?.expanded ?? {},
  );
  const [journal, setJournal] = useState(draft?.journal ?? "");
  const [promptIndex, setPromptIndex] = useState(draft?.promptIndex ?? 0);
  const color = moodTint(value);
  const busy = action.busy || media.picking;
  const base = useMemo(
    () =>
      step === 1
        ? browseFeelings(value)
            .slice(0, feelingPageSize)
            .map((item) => item.word)
        : [],
    [step, value],
  );
  const visible = query.trim()
    ? searchFeelings(query).map(({ word }) => ({ word, suggested: false }))
    : visibleFeelings(base, feelings, expanded);
  const suggested = suggestedImpacts(feelings);
  const input = { valence: value, feelings, impacts: selected };
  const prompts = journalPrompts(input);
  const prompt = prompts[promptIndex % prompts.length];
  const [title, description] = [
    [
      "How are you feeling?",
      "Move the slider to match how you feel right now.",
    ],
    [
      "What describes this feeling?",
      "Pick any that fit. Mixed feelings are welcome.",
    ],
    [
      "What’s having the biggest impact?",
      "Pick any that fit, or skip this step.",
    ],
    [prompt, "Optional. Your circle will see it."],
  ][step];
  const final = step === 3;
  const skip =
    (step === 1 && !feelings.length) || (step === 2 && !selected.length);
  function next() {
    if (!final) return setStep(step + 1);
    void action.run(async () => {
      const mediaIds = await media.upload();
      await action.mutate("/api/mood", "POST", {
        ...input,
        journal,
        prompt: journal.trim() ? prompt : undefined,
        mediaIds,
      });
      close();
    });
  }
  function choose(word: string) {
    if (!feelings.includes(word))
      setExpanded(expandFeeling(word, base, feelings, expanded));
    setFeelings(toggle(feelings, word));
  }
  function impactChips(ids: string[]) {
    return (
      <View style={layout.wrap}>
        {ids.map((id) => {
          const item = impactDetails(id);
          return (
            item && (
              <Chip
                key={id}
                label={item.label}
                color={color}
                icon={impactIcons[item.id]}
                selected={selected.includes(id)}
                onPress={() => setSelected(toggle(selected, id))}
              />
            )
          );
        })}
      </View>
    );
  }
  return (
    <ComposerSheet
      title={title}
      description={description}
      steps={["Mood", "Feelings", "Impacts", "Reflection"]}
      step={step}
      tint={color}
      close={() => {
        if (circle)
          drafts?.moods.set(circle.id, {
            step,
            value,
            feelings,
            selected,
            query,
            expanded,
            journal,
            promptIndex,
            items: media.keepForDraft(),
          });
        close();
      }}
      back={step ? () => setStep(step - 1) : undefined}
      next={next}
      final={final}
      label={
        final
          ? action.busy
            ? "Sharing…"
            : "Share check-in"
          : skip
            ? "Skip for now"
            : "Next"
      }
      busy={busy}
      error={final ? action.error : undefined}
      extra={
        final && (
          <IconButton
            icon={Shuffle}
            label="Try another prompt"
            disabled={busy}
            onPress={() => setPromptIndex(promptIndex + 1)}
          />
        )
      }
      selected={
        step === 1 && feelings.length ? (
          <View style={{ gap: 6 }}>
            <T size={12} color={c.muted}>
              {feelings.length} selected
            </T>
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 7 }}
            >
              {feelings.map((word) => (
                <Chip
                  key={word}
                  label={word}
                  color={color}
                  selected
                  remove
                  onPress={() => choose(word)}
                />
              ))}
            </ScrollView>
          </View>
        ) : (
          <UploadProgress media={media} />
        )
      }
    >
      {step === 0 && <MoodScale value={value} onChange={setValue} />}
      {step === 1 && (
        <>
          <View style={{ gap: 8 }}>
            <View
              style={[
                layout.row,
                {
                  backgroundColor: "#ffffff0d",
                  borderColor: c.input,
                  borderWidth: 1,
                  borderRadius: 14,
                  paddingHorizontal: 13,
                },
              ]}
            >
              <Search size={18} color={c.muted} />
              <TextInput
                style={[
                  layout.flex,
                  { color: c.text, fontSize: 16, minHeight: 46 },
                ]}
                placeholder="Search all feelings"
                accessibilityLabel="Search feelings"
                placeholderTextColor={c.muted}
                clearButtonMode="while-editing"
                autoCorrect={false}
                autoCapitalize="none"
                keyboardAppearance="dark"
                returnKeyType="search"
                selectionColor={color}
                value={query}
                onChangeText={setQuery}
              />
            </View>
            <T size={13} color={c.muted}>
              {query.trim()
                ? "Search includes every mood."
                : "Tap a feeling to see related words, or search for your own."}
            </T>
          </View>
          <View style={layout.wrap}>
            {visible.map(({ word, suggested }) => (
              <Chip
                key={word}
                label={word}
                selected={feelings.includes(word)}
                suggested={suggested}
                color={color}
                onPress={() => choose(word)}
              />
            ))}
            {!visible.length && (
              <T color={c.muted}>
                No matching feelings. Try another word or clear your search.
              </T>
            )}
          </View>
        </>
      )}
      {step === 2 && (
        <>
          {!!suggested.length && (
            <View style={{ gap: 10 }}>
              <T weight="600" color={c.muted}>
                Suggested
              </T>
              {impactChips(suggested)}
            </View>
          )}
          <View style={{ gap: 10 }}>
            {!!suggested.length && (
              <T weight="600" color={c.muted}>
                More
              </T>
            )}
            {impactChips(
              impacts
                .map((item) => item.id)
                .filter((id) => !suggested.includes(id)),
            )}
          </View>
        </>
      )}
      {final && (
        <>
          <MoodSummary
            value={value}
            feelings={feelings}
            impacts={selected}
            card
          />
          <TextInput
            accessibilityLabel={prompt}
            multiline
            placeholder="Write as much or as little as you like."
            placeholderTextColor={c.quiet}
            selectionColor={color}
            keyboardAppearance="dark"
            editable={!busy}
            maxLength={5000}
            value={journal}
            onChangeText={setJournal}
            style={{
              fontSize: 17,
              lineHeight: 25,
              color: c.text,
              minHeight: 144,
              padding: 14,
              paddingTop: 12,
              backgroundColor: "#ffffff09",
              borderWidth: 1,
              borderColor: c.input,
              borderRadius: 14,
            }}
          />
          {journal.length > 4500 && (
            <T size={13} color={c.muted}>
              {journal.length.toLocaleString()}/5,000
            </T>
          )}
          <ComposerMedia media={media} busy={busy} />
        </>
      )}
    </ComposerSheet>
  );
}
