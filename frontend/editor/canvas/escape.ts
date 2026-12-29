export function onEscape(held: unknown, page: EventTarget, cancel: () => void, first = false): (() => void) | undefined {
  if (!held) return;
  const press = (event: Event) => {
    if ((event as KeyboardEvent).key !== "Escape") return;
    event.preventDefault();
    cancel();
  };
  page.addEventListener("keydown", press, first);
  return () => page.removeEventListener("keydown", press, first);
}
