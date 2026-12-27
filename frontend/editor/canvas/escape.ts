export function onEscape(page: EventTarget, cancel: () => void): () => void {
  const press = (event: Event) => {
    if ((event as KeyboardEvent).key !== "Escape") return;
    event.preventDefault();
    cancel();
  };
  page.addEventListener("keydown", press);
  return () => page.removeEventListener("keydown", press);
}
