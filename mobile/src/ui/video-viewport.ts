import { createContext } from "react";
import type { View as NativeView } from "react-native";

type View = Pick<React.ComponentRef<typeof NativeView>, "measureInWindow">;

export function createVideoViewport(windowHeight: () => number) {
  const videos = new Map<View, (selected: boolean) => void>();
  let revision = 0;
  function update() {
    const current = ++revision;
    if (!videos.size) return;
    const height = windowHeight();
    let pending = videos.size;
    let closest = Infinity;
    let winner: View | undefined;
    for (const view of videos.keys()) {
      view.measureInWindow((_, top, width, size) => {
        if (revision !== current) return;
        const visible = Math.min(height, top + size) - Math.max(0, top);
        const distance = Math.abs(top + size / 2 - height / 2);
        if (
          width > 0 &&
          size > 0 &&
          visible >= 0.65 * Math.min(size, height) &&
          distance < closest
        ) {
          closest = distance;
          winner = view;
        }
        if (--pending === 0) {
          for (const [node, select] of videos) select(node === winner);
        }
      });
    }
  }
  return {
    update,
    observe(view: View, select: (selected: boolean) => void) {
      videos.set(view, select);
      update();
      return () => {
        videos.delete(view);
        update();
      };
    },
  };
}

export const VideoViewport = createContext<ReturnType<
  typeof createVideoViewport
> | null>(null);
