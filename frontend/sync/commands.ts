export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=color]):not([type=radio])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  return isTyping(focused) ? "text" : "file";
}

type Page = EventTarget & Pick<Document, "activeElement" | "execCommand">;

export function undoInField(command: string, page: Page) {
  const focused = page.activeElement;
  let refused = false;
  const refuseOthers = (event: Event) => {
    if (event.target === focused) return;
    event.preventDefault();
    refused = true;
  };
  page.addEventListener("beforeinput", refuseOthers);
  page.execCommand(command);
  if (refused) page.execCommand(command === "undo" ? "redo" : "undo");
  page.removeEventListener("beforeinput", refuseOthers);
}
