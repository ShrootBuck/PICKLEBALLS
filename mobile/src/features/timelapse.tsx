import { router, useFocusEffect } from "expo-router";
import { Check, ChevronLeft, Film, Timer, Video, X } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import type { SocialTask } from "../../../lib/social-types";
import { formatDuration, outputSeconds } from "../data/capture";
import {
  ensureThumbnail,
  exportIsCurrent,
  listTimelapses,
  type TimelapseMeta,
  timelapseSupported,
} from "../data/timelapses";
import {
  Button,
  c,
  Empty,
  IconButton,
  Loading,
  layout,
  Notice,
  T,
} from "../ui/kit";
import { Recorder } from "./recorder";
import { TimelapseEditor } from "./timelapse-editor";

function ClipTile({ item, open }: { item: TimelapseMeta; open: () => void }) {
  const [thumbnail, setThumbnail] = useState<string>();
  useEffect(() => {
    let live = true;
    void ensureThumbnail(item)
      .then((uri) => {
        if (live) setThumbnail(uri);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [item]);
  const date = new Date(item.createdAt);
  const title =
    item.spec.focus.trim() ||
    date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const recorded = formatDuration(item.summary.activeSeconds);
  const duration = outputSeconds(item.spec, item.summary.activeSeconds);
  const day = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  const saved = item.export?.savedToPhotos && exportIsCurrent(item);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${day}, ${recorded} recorded`}
      style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.65 : 1 }]}
      onPress={open}
    >
      <View style={styles.image}>
        {thumbnail ? (
          <Image
            source={{ uri: thumbnail }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <Film color={c.muted} />
        )}
        {!!saved && (
          <View style={styles.saved}>
            <Check size={14} color={c.mint} />
          </View>
        )}
        <View style={styles.duration}>
          <T size={12} weight="600">
            {formatDuration(duration)}
          </T>
        </View>
      </View>
      <T size={15} weight="600" lines={1}>
        {title}
      </T>
      <T size={13} color={c.muted} lines={1}>
        {day} · {recorded} recorded
      </T>
    </Pressable>
  );
}

/** Same local library from the profile, camera, and any attachment picker. */
export function TimelapseLibrary({
  record,
  open,
}: {
  record?: () => void;
  open?: (id: string) => void;
}) {
  const [items, setItems] = useState<TimelapseMeta[]>();
  const [failed, setFailed] = useState(false);
  const { width } = useWindowDimensions();
  const columns = width >= 900 ? 4 : width >= 580 ? 3 : 2;
  useFocusEffect(
    useCallback(() => {
      let live = true;
      setFailed(false);
      void listTimelapses()
        .then((value) => {
          if (live) setItems(value);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
      return () => {
        live = false;
      };
    }, []),
  );
  if (!timelapseSupported)
    return (
      <Empty
        icon={Timer}
        title="Timelapses need the iOS app"
        detail="Record and edit timelapses in Pickle Balls on iPhone or iPad."
      />
    );
  return (
    <FlatList
      key={columns}
      style={{ flex: 1 }}
      data={items ?? []}
      keyExtractor={(item) => item.id}
      numColumns={columns}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        paddingHorizontal: Math.max(10, (width - 1000) / 2),
        paddingTop: 12,
        paddingBottom: 44,
      }}
      initialNumToRender={columns * 2}
      maxToRenderPerBatch={columns}
      windowSize={3}
      ListHeaderComponent={
        <View style={{ marginHorizontal: 7, marginBottom: 20, gap: 16 }}>
          <Button
            full
            kind="primary"
            icon={Video}
            label="Record a timelapse"
            onPress={
              record ??
              (() => router.navigate("/timelapse/record?from=library" as never))
            }
          />
          {failed && <Notice message="Couldn't load your recordings." />}
        </View>
      }
      ListEmptyComponent={
        failed ? undefined : !items ? (
          <Loading />
        ) : (
          <Empty
            icon={Film}
            title="No timelapses yet"
            detail="Your recordings stay on this device. Choose one to edit, save to Photos or attach to a post."
          />
        )
      }
      renderItem={({ item }) => (
        <View style={{ width: `${100 / columns}%` }}>
          <ClipTile
            item={item}
            open={() =>
              open
                ? open(item.id)
                : router.navigate(`/timelapse/edit/${item.id}` as never)
            }
          />
        </View>
      )}
    />
  );
}

type Stage = "record" | "library" | { id: string };

/** Never dismiss one iOS sheet while presenting another. The composer stays
 * mounted, and a saved take can be edited before the user chooses Attach. */
export function TimelapseFlow({
  close,
  attach,
  initialFocus,
  taskId,
  fromLibrary = false,
}: {
  close: () => void;
  attach?: (id: string, uri: string) => void;
  initialFocus?: string;
  taskId?: string;
  fromLibrary?: boolean;
}) {
  const [stage, setStage] = useState<Stage>(attach ? "library" : "record");
  const [openedLibrary, setOpenedLibrary] = useState(!!attach);
  const safe = useSafeAreaInsets();
  const library = () => {
    if (fromLibrary) return close();
    setOpenedLibrary(true);
    setStage("library");
  };
  const exit = openedLibrary ? library : close;
  if (stage === "record")
    return (
      <Recorder
        taskId={taskId}
        initialFocus={initialFocus}
        onLibrary={library}
        onExit={(id) => (id ? setStage({ id }) : exit())}
      />
    );
  if (stage === "library")
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: c.bg,
          paddingTop: safe.top,
          paddingLeft: safe.left,
          paddingRight: safe.right,
        }}
      >
        <View style={[layout.row, { paddingHorizontal: 8 }]}>
          <IconButton
            icon={attach ? X : ChevronLeft}
            label={attach ? "Close timelapses" : "Back to camera"}
            onPress={
              attach
                ? close
                : () => {
                    setOpenedLibrary(false);
                    setStage("record");
                  }
            }
          />
          <T
            size={18}
            weight="600"
            style={{ ...layout.flex, textAlign: "center" }}
          >
            Timelapses
          </T>
          <View style={{ width: 44 }} />
        </View>
        <TimelapseLibrary
          record={() => setStage("record")}
          open={(id) => setStage({ id })}
        />
      </View>
    );
  return <TimelapseEditor id={stage.id} close={exit} attach={attach} />;
}

export function TimelapseAttach({
  disabled,
  onAttach,
  compact = false,
  recording,
}: {
  disabled?: boolean;
  onAttach: (id: string, uri: string) => void;
  compact?: boolean;
  recording?: SocialTask;
}) {
  const [open, setOpen] = useState(false);
  if (!timelapseSupported) return null;
  return (
    <>
      <Button
        kind={compact ? "secondary" : "outline"}
        compact={compact}
        full={!compact}
        icon={Timer}
        label="Timelapse"
        disabled={disabled || open}
        onPress={() => setOpen(true)}
      />
      {open && (
        <Modal visible presentationStyle="fullScreen" animationType="slide">
          <SafeAreaProvider>
            <TimelapseFlow
              initialFocus={recording?.title}
              taskId={recording?.id}
              close={() => setOpen(false)}
              attach={(id, uri) => {
                onAttach(id, uri);
                setOpen(false);
              }}
            />
          </SafeAreaProvider>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { marginHorizontal: 7, marginBottom: 20, gap: 2 },
  image: {
    aspectRatio: 4 / 5,
    backgroundColor: c.card,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    overflow: "hidden",
    marginBottom: 6,
  },
  saved: {
    position: "absolute",
    right: 8,
    top: 8,
    padding: 5,
    borderRadius: 12,
    backgroundColor: "#000b",
  },
  duration: {
    position: "absolute",
    right: 8,
    bottom: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
    backgroundColor: "#000a",
  },
});
