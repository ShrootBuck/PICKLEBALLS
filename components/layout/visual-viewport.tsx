"use client";

import { useEffect } from "react";

// Mobile keyboards shrink the visible viewport without changing dvh. Keep
// the app frame, dialogs, and sheets inside the area the user can see and touch.
export function VisualViewportSync() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const style = root.style;
    let frame = 0;
    let height = viewport.height;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Preserve normal panning and magnification when the user pinch-zooms.
        if (Math.abs(viewport.scale - 1) > 0.01) return;
        style.setProperty("--visual-viewport-height", `${viewport.height}px`);
        style.setProperty("--visual-viewport-top", `${viewport.offsetTop}px`);
        style.setProperty(
          "--visual-viewport-bottom",
          `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
        );
        // Browser toolbars change the height by less than this; a keyboard
        // by much more. While it is open, the tab bar and home-indicator
        // padding give their room back to what is being typed.
        root.toggleAttribute(
          "data-keyboard",
          window.innerHeight - viewport.height > 150,
        );
        // The resized frame can leave the field being typed in under the
        // keyboard. Bring it back once the new size has been laid out.
        if (viewport.height !== height)
          requestAnimationFrame(revealFocusedField);
        height = viewport.height;
      });
    };
    const revealFocusedField = () => {
      const field = document.activeElement;
      if (
        field instanceof HTMLElement &&
        field.matches("input, textarea, select, [contenteditable='true']")
      )
        // Scroll margins keep it clear of pinned action bars.
        field.scrollIntoView({ block: "nearest", behavior: "instant" });
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      style.removeProperty("--visual-viewport-height");
      style.removeProperty("--visual-viewport-top");
      style.removeProperty("--visual-viewport-bottom");
      root.removeAttribute("data-keyboard");
    };
  }, []);
  return null;
}
