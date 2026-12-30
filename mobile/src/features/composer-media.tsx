import { useVideoPlayer, VideoView } from "expo-video";
import { Camera, ImagePlus, Upload, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Image, Pressable, useWindowDimensions, View } from "react-native";
import { maxMediaCount } from "../../../lib/media-policy";
import type { SocialTask } from "../../../lib/social-types";
import {
  type Attachment,
  chooseAttachments,
  releaseAttachment,
  uploadAttachments,
} from "../data/composer-media";
import { useApp } from "../data/state";
import { timelapseSupported } from "../data/timelapses";
import { alpha, Button, c, layout, Notice, T, useAccent } from "../ui/kit";
import { TimelapseAttach } from "./timelapse";

export function useComposerMedia(initial: Attachment[] = []) {
  const { circle } = useApp();
  const [items, setItems] = useState<Attachment[]>(initial);
  const files = useRef<Attachment[]>(initial);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number>();
  useEffect(
    () => () => {
      for (const file of files.current) releaseAttachment(file);
    },
    [],
  );
  function change(next: Attachment[]) {
    setError("");
    files.current = next;
    setItems(next);
  }
  async function pick(camera: boolean) {
    if (picking) return;
    setPicking(true);
    setError("");
    try {
      const added = await chooseAttachments(items, camera);
      change([...items, ...added]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the picker.");
    } finally {
      setPicking(false);
    }
  }
  async function upload() {
    if (!circle) throw new Error("Choose a circle before posting.");
    if (!items.length) return [];
    setProgress(0);
    try {
      return await uploadAttachments(circle.id, items, setProgress);
    } finally {
      setProgress(undefined);
    }
  }
  function remove(item: Attachment) {
    change(items.filter((file) => file !== item));
    releaseAttachment(item);
  }
  function attach(id: string, uri: string) {
    change([
      ...items,
      {
        id,
        uri,
        key: id,
        name: "Timelapse",
        mimeType: "video/mp4",
        size: 0,
        timelapse: true,
      },
    ]);
  }
  function keepForDraft() {
    files.current = [];
    return items;
  }
  return {
    items,
    pick,
    remove,
    attach,
    picking,
    error,
    upload,
    progress,
    keepForDraft,
  };
}

type Media = ReturnType<typeof useComposerMedia>;

function Clip({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return (
    <VideoView
      player={player}
      nativeControls
      style={{ width: "100%", height: 120 }}
    />
  );
}

export function Previews({
  media,
  editable = false,
}: {
  media: Media;
  editable?: boolean;
}) {
  if (!media.items.length) return null;
  return (
    <View style={layout.wrap}>
      {media.items.map((item, index) => (
        <View
          key={item.key}
          style={{ width: media.items.length === 1 ? "100%" : "48%", gap: 4 }}
        >
          <View
            style={{
              backgroundColor: c.card,
              overflow: "hidden",
              borderRadius: 12,
            }}
          >
            {item.mimeType.startsWith("video/") ? (
              <Clip uri={item.uri} />
            ) : (
              <Image
                accessibilityLabel={item.name}
                source={{ uri: item.uri }}
                resizeMode="contain"
                style={{
                  height: media.items.length === 1 ? 195 : 120,
                  width: "100%",
                }}
              />
            )}
            {editable && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.name}`}
                onPress={() => media.remove(item)}
                hitSlop={7}
                style={{
                  position: "absolute",
                  right: 6,
                  top: 6,
                  padding: 7,
                  backgroundColor: "#000b",
                  borderRadius: 20,
                }}
              >
                <X size={16} color={c.text} />
              </Pressable>
            )}
          </View>
          <View style={layout.row}>
            <T style={layout.flex} lines={1} size={12} color={c.muted}>
              {item.timelapse ? `Timelapse ${index + 1}` : item.name}
            </T>
            {item.size > 0 && (
              <T size={12} color={c.quiet}>
                {item.size < 1048576
                  ? `${Math.max(1, Math.round(item.size / 1024))} KB`
                  : `${(item.size / 1048576).toFixed(1)} MB`}
              </T>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export function UploadProgress({ media }: { media: Media }) {
  const accent = useAccent();
  if (media.progress === undefined) return null;
  return (
    <View
      style={{ gap: 6 }}
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round(media.progress * 100),
      }}
    >
      <T color={c.muted}>
        {media.progress === 1
          ? "Finishing upload…"
          : `Uploading… ${Math.round(media.progress * 100)}%`}
      </T>
      <View style={{ height: 5, backgroundColor: c.raised, borderRadius: 5 }}>
        <View
          style={{
            height: 5,
            borderRadius: 5,
            width: `${media.progress * 100}%` as `${number}%`,
            backgroundColor: accent,
          }}
        />
      </View>
    </View>
  );
}

export function ComposerMedia({
  media,
  busy,
  task,
}: {
  media: Media;
  busy: boolean;
  task?: SocialTask;
}) {
  const accent = useAccent();
  const { fontScale } = useWindowDimensions();
  const actionWidth = 160 * Math.max(1, fontScale);
  const count = media.items.length;
  const full = count >= maxMediaCount;
  const [expanded, setExpanded] = useState(false);
  if (!task && !expanded && !count)
    return (
      <View style={{ alignSelf: "flex-start" }}>
        <Button
          kind="outline"
          label="Add photos or videos"
          icon={ImagePlus}
          disabled={busy}
          onPress={() => setExpanded(true)}
        />
      </View>
    );
  return (
    <View style={{ gap: 12 }}>
      <View style={layout.row}>
        <T weight="600" size={15} style={layout.flex}>
          {task ? "Proof photos or videos" : "Attach photos or videos"}
        </T>
        <T size={13} color={count ? accent : c.muted}>
          {count} of {maxMediaCount}
        </T>
      </View>
      {!full && (
        <>
          <View
            style={{
              gap: 12,
              alignItems: "center",
              borderColor: alpha(accent, 0.48),
              backgroundColor: alpha(accent, 0.055),
              borderWidth: 1,
              borderStyle: "dashed",
              borderRadius: 16,
              padding: count ? 12 : 24,
            }}
          >
            {!count && (
              <>
                <Upload size={26} color={accent} />
                <T weight="500" size={16}>
                  Choose photos or videos
                </T>
              </>
            )}
            <Button
              kind="outline"
              icon={ImagePlus}
              label={count ? "Add files" : "Photo library"}
              disabled={busy}
              onPress={() => media.pick(false)}
            />
          </View>
          <View style={[layout.wrap, { alignItems: "stretch" }]}>
            <View style={{ flexGrow: 1, flexBasis: actionWidth }}>
              <Button
                full
                kind="outline"
                icon={Camera}
                label="Take a photo"
                disabled={busy}
                onPress={() => media.pick(true)}
              />
            </View>
            {timelapseSupported && (
              <View style={{ flexGrow: 1, flexBasis: actionWidth }}>
                <TimelapseAttach
                  recording={task}
                  disabled={busy}
                  onAttach={media.attach}
                />
              </View>
            )}
          </View>
        </>
      )}
      <T color={c.muted} size={13}>
        {full
          ? "Remove an attachment to add another."
          : "Up to 6 files. Photos up to 100 MB, videos up to 5 GB."}
      </T>
      <Notice message={media.error} />
      <Previews media={media} editable={!busy} />
    </View>
  );
}
