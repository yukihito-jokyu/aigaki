import type { Held } from "../tools/gestures.ts";

export function onEscape(held: Held | undefined, page: EventTarget, cancel: () => void): (() => void) | undefined {
  if (!held) return;
  const press = (event: Event) => {
    if ((event as KeyboardEvent).key !== "Escape") return;
    event.preventDefault();
    cancel();
  };
  page.addEventListener("keydown", press);
  return () => page.removeEventListener("keydown", press);
}
