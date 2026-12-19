import { fetch as nativeFetch } from "expo/fetch";
import * as Picker from "expo-document-picker";
import { File as LocalFile } from "expo-file-system";
import { Moon } from "lucide-react-native";
import { useState } from "react";
import { Platform } from "react-native";
import type { SleepBoard } from "../../../lib/mobile-types";
import { sleepConsent } from "../../../lib/privacy-disclosures";
import { apiOrigin, credentials } from "../data/api";
import { invalidate, useAction, useApp, useResource } from "../data/state";
import {
  Button,
  Card,
  c,
  DateStepper,
  Heading,
  Loading,
  Notice,
  Row,
  Sheet,
  T,
  Toggle,
} from "../ui/kit";

function duration(minutes: number | null) {
  if (minutes === null) return "Not logged";
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function label(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

async function pickScreenshot() {
  const picked = await Picker.getDocumentAsync({
    type: "image/*",
    multiple: false,
    copyToCacheDirectory: true,
    base64: false,
  });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  const copy = Platform.OS === "web" ? null : new LocalFile(asset.uri);
  const file = copy ?? asset.file;
  try {
    if (!file?.size || file.size > 10 * 1024 * 1024)
      throw new Error("Choose a screenshot up to 10 MB.");
    return {
      name: asset.name,
      type: asset.mimeType || file.type,
      body: await file.arrayBuffer(),
    };
  } finally {
    // The native picker creates a temporary copy. Never delete an original.
    if (copy?.exists && copy.uri.includes("/DocumentPicker/")) copy.delete();
  }
}

function SleepForm({
  saved,
  circleId,
  today,
  close,
}: {
  circleId: string;
  today: string;
  close: () => void;
  saved: () => void;
}) {
  const [file, setFile] =
    useState<Awaited<ReturnType<typeof pickScreenshot>>>(null);
  const [consent, setConsent] = useState(false);
  const action = useAction();
  const [reading, setReading] = useState(false);
  return (
    <Sheet
      title="Log sleep"
      close={() => {
        if (!reading) close();
      }}
    >
      <T weight="600">Last night · Woke up {label(today)}</T>
      <T color={c.muted}>
        Choose one night showing Time Asleep in Apple Health or Sleep Duration
        in Garmin Connect.{" "}
        {Platform.OS === "ios" ? "Save your screenshot to Files first." : ""}
      </T>
      <Button
        label={file ? "Change screenshot" : "Choose screenshot"}
        disabled={action.busy}
        onPress={() =>
          action.run(async () => {
            setConsent(false);
            const selected = await pickScreenshot();
            if (selected) {
              setFile(selected);
            }
          })
        }
      />
      <T color={c.muted} size={13}>
        Only your duration goes to your circle. Pickle Balls doesn’t save the
        screenshot.
      </T>
      {file && (
        <>
          <T>{file.name}</T>
          <Row
            title="Allow AI reading"
            detail={sleepConsent}
            right={
              <Toggle
                label="Allow AI reading"
                disabled={action.busy}
                value={consent}
                onValueChange={setConsent}
              />
            }
          />
        </>
      )}
      <Button
        label={reading ? "Reading screenshot…" : "Read and share duration"}
        kind="primary"
        disabled={!file || !consent || action.busy}
        onPress={() =>
          action.run(async () => {
            if (!file || !consent) return;
            setReading(true);
            try {
              const url =
                apiOrigin +
                `/api/sleep?circleId=${encodeURIComponent(circleId)}&day=${today}`;
              const headers = {
                ...(await credentials(circleId)),
                "content-type": file.type,
                "x-sleep-consent": "yes",
              };
              const options = { method: "POST", headers, body: file.body };
              const response =
                Platform.OS === "web"
                  ? await fetch(url, options)
                  : await nativeFetch(url, { ...options, credentials: "omit" });
              const result = await response.json().catch(() => null);
              if (!response.ok || !result)
                throw new Error(
                  result?.error ?? "Couldn’t read your screenshot. Try again.",
                );
              invalidate(["sleep"]);
              saved();
            } finally {
              setReading(false);
            }
          })
        }
      />
      <Notice message={action.error} />
    </Sheet>
  );
}

export function Sleep({ circleId }: { circleId: string }) {
  const { boot } = useApp();
  const [day, setDay] = useState("");
  const [posting, setPosting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const action = useAction();
  const { data, error } = useResource<SleepBoard>(
    `/api/sleep${day ? `?day=${day}` : ""}`,
  );
  if (!data) return <Loading error={error} />;
  const mine = data.members.find((p) => p.userId === boot?.viewer?.id);
  const selectDay = (date: string) => {
    setDay(date === data.today ? "" : date);
    setRemoving(false);
  };
  return (
    <>
      <Heading title="Sleep" detail="Time asleep by wake-up date." />
      <Button
        kind="primary"
        icon={Moon}
        label={
          data.history.at(-1)?.minutes != null
            ? "Update last night"
            : "Log last night"
        }
        onPress={() => setPosting(true)}
      />
      <DateStepper value={data.day} latest={data.today} change={selectDay} />
      <Card list title={data.day === data.today ? "Last night" : "Your circle"}>
        {data.members.map((p) => (
          <Row
            key={p.userId}
            title={p.name + (p === mine ? " (you)" : "")}
            right={<T weight="600">{duration(p.minutes)}</T>}
          />
        ))}
      </Card>
      {mine?.minutes != null &&
        (removing ? (
          <Card>
            <T>Remove your sleep duration for {label(data.day)}?</T>
            <Button
              kind="danger"
              label="Remove"
              disabled={action.busy}
              onPress={() =>
                action.run(async () => {
                  await action.mutate(
                    `/api/sleep?circleId=${encodeURIComponent(circleId)}&day=${data.day}`,
                    "DELETE",
                  );
                  setRemoving(false);
                })
              }
            />
            <Button label="Cancel" onPress={() => setRemoving(false)} />
          </Card>
        ) : (
          <Button
            kind="plain"
            label="Remove sleep entry"
            onPress={() => setRemoving(true)}
          />
        ))}
      <Notice message={action.error || error} />
      <Card
        list
        title="Your last 7 nights"
        detail={
          data.average === null
            ? "Log a night to see your average."
            : `${duration(data.average)} average`
        }
      >
        {[...data.history].reverse().map((n) => (
          <Row
            key={n.day}
            title={label(n.day)}
            right={<T>{duration(n.minutes)}</T>}
            onPress={() => selectDay(n.day)}
          />
        ))}
      </Card>
      {posting && (
        <SleepForm
          key={data.today}
          circleId={circleId}
          today={data.today}
          close={() => setPosting(false)}
          saved={() => {
            setPosting(false);
            selectDay(data.today);
          }}
        />
      )}
    </>
  );
}
