"use client";

import { activeMutations, refreshBusyEvent } from "@/lib/app-refresh";
import {
  type Editable,
  editable,
  fieldValue as value,
} from "@/lib/form-snapshot";

export const deploymentChangedEvent = "pb:deployment-changed";
let initialRelease: string | null = null;
let pendingRelease: string | null = null;
const blockers = new Set<() => boolean>();

export function initializeDeployment(release: string | null) {
  initialRelease = release;
  pendingRelease = null;
}

export function observeDeployment(release: string | null | undefined) {
  if (
    !release ||
    !initialRelease ||
    release === initialRelease ||
    release === pendingRelease
  )
    return;
  pendingRelease = release;
  window.dispatchEvent(new Event(deploymentChangedEvent));
}

export const deploymentPending = () => pendingRelease !== null;

export function holdDeployment(hasWork: () => boolean = () => true) {
  blockers.add(hasWork);
  return () => {
    blockers.delete(hasWork);
    window.dispatchEvent(new Event(refreshBusyEvent));
  };
}

export async function checkDeployment() {
  const response = await fetch("/api/release", {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("The app is reconnecting.");
  const data = await response.json();
  observeDeployment(data.release);
  return !deploymentPending();
}

// A pending update must never force a reload over work held only in memory.
// Form/dialog protection is deliberately conservative; closing the editor or
// saving its form releases it. Existing durable drafts/outboxes remain intact.
export function installDeploymentRecovery() {
  const baselines = new WeakMap<Editable, string>();
  const dirty = new Set<Editable>();
  let lastInteraction = Date.now();
  let checking = false;
  let reloading = false;
  const focus = (event: Event) => {
    if (editable(event.target) && !dirty.has(event.target))
      baselines.set(event.target, value(event.target));
  };
  const managedOrClosing = (element: Editable) =>
    element.closest(
      '[data-unload-managed], [role="dialog"][data-ending-style], [role="alertdialog"][data-ending-style]',
    );
  const input = (event: Event) => {
    lastInteraction = Date.now();
    if (
      !editable(event.target) ||
      managedOrClosing(event.target) ||
      event.target.type === "search" ||
      event.target.closest("[role=search]")
    )
      return;
    const element = event.target;
    if (!baselines.has(element))
      baselines.set(
        element,
        element instanceof HTMLInputElement &&
          ["checkbox", "radio"].includes(element.type)
          ? String(element.defaultChecked)
          : element instanceof HTMLSelectElement
            ? ((
                Array.from(element.options).find(
                  (option) => option.defaultSelected,
                ) ?? element.options[0]
              )?.value ?? "")
            : element.defaultValue,
      );
    if (value(element) === baselines.get(element)) dirty.delete(element);
    else dirty.add(element);
  };
  const saved = (event: Event) => {
    const snapshots = (event as CustomEvent<Array<[Editable, string]>>).detail;
    for (const [element, savedValue] of snapshots ?? []) {
      baselines.set(element, savedValue);
      if (value(element) === savedValue) {
        dirty.delete(element);
      }
    }
  };
  const hasUnsavedWork = () => {
    for (const element of dirty) {
      if (
        !element.isConnected ||
        managedOrClosing(element) ||
        value(element) === baselines.get(element)
      )
        dirty.delete(element);
    }
    return (
      activeMutations() > 0 ||
      [...blockers].some((hasWork) => hasWork()) ||
      dirty.size > 0 ||
      [
        ...document.querySelectorAll<HTMLInputElement>('input[type="file"]'),
      ].some((input) => !managedOrClosing(input) && !!input.files?.length)
    );
  };
  // An open dialog delays automatic upgrades, but does not by itself mean
  // leaving the page would lose work (including during its exit animation).
  const hasWork = () =>
    hasUnsavedWork() ||
    !!document.querySelector('[role="dialog"], [role="alertdialog"]');
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!hasUnsavedWork()) return;
    event.preventDefault();
    event.returnValue = "";
  };
  const interact = () => {
    lastInteraction = Date.now();
  };
  const upgrade = async () => {
    if (
      !deploymentPending() ||
      checking ||
      reloading ||
      document.visibilityState === "hidden" ||
      !navigator.onLine ||
      hasWork() ||
      editable(document.activeElement) ||
      (document.activeElement instanceof HTMLElement &&
        document.activeElement.isContentEditable) ||
      Date.now() - lastInteraction < 10_000
    )
      return;
    checking = true;
    try {
      await checkDeployment();
      if (hasWork() || Date.now() - lastInteraction < 10_000) return;
      // Bound automatic reloads even if a proxy alternates old/new containers.
      const previous = Number(sessionStorage.getItem("pb:last-upgrade") ?? 0);
      if (Date.now() - previous < 60_000) return;
      sessionStorage.setItem("pb:last-upgrade", String(Date.now()));
      sessionStorage.setItem(
        "pb:upgrade-scroll",
        JSON.stringify({
          path: location.pathname + location.search,
          at: Date.now(),
          window: window.scrollY,
          main: document.getElementById("main")?.scrollTop ?? 0,
        }),
      );
      reloading = true;
      window.location.reload();
    } catch {
      /* Keep the current UI. A later tick retries without discarding work. */
    } finally {
      checking = false;
    }
  };
  try {
    const saved = JSON.parse(
      sessionStorage.getItem("pb:upgrade-scroll") ?? "null",
    );
    sessionStorage.removeItem("pb:upgrade-scroll");
    if (
      saved?.path === location.pathname + location.search &&
      Date.now() - saved.at < 60_000
    ) {
      requestAnimationFrame(() => {
        window.scrollTo(0, saved.window);
        document.getElementById("main")?.scrollTo(0, saved.main);
      });
    }
  } catch {
    /* Storage is optional. */
  }
  const timer = setInterval(() => {
    void upgrade();
  }, 2000);
  document.addEventListener("focusin", focus);
  document.addEventListener("input", input);
  document.addEventListener("change", input);
  document.addEventListener("pointerdown", interact);
  document.addEventListener("keydown", interact);
  window.addEventListener("pb:form-saved", saved);
  window.addEventListener("beforeunload", beforeUnload);
  return () => {
    clearInterval(timer);
    document.removeEventListener("focusin", focus);
    document.removeEventListener("input", input);
    document.removeEventListener("change", input);
    document.removeEventListener("pointerdown", interact);
    document.removeEventListener("keydown", interact);
    window.removeEventListener("pb:form-saved", saved);
    window.removeEventListener("beforeunload", beforeUnload);
  };
}
