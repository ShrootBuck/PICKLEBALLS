export type Editable =
  | HTMLInputElement
  | HTMLTextAreaElement
  | HTMLSelectElement;
export function editable(target: EventTarget | null): target is Editable {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
export function fieldValue(element: Editable) {
  return element instanceof HTMLInputElement &&
    ["checkbox", "radio"].includes(element.type)
    ? String(element.checked)
    : element.value;
}
export function snapshotActiveForm() {
  const active = document.activeElement;
  const form =
    active instanceof HTMLButtonElement || editable(active)
      ? active.form
      : active?.closest("form");
  return [...(form?.elements ?? [])]
    .filter(editable)
    .map((element) => [element, fieldValue(element)] as const);
}
