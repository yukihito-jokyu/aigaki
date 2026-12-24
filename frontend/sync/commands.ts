export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=color])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  return isTyping(focused) ? "text" : "file";
}

const ELEMENT_COMMANDS = ["duplicate", "delete", "group", "ungroup"] as const;
export type ElementCommand = (typeof ELEMENT_COMMANDS)[number];

export const elementCommand = (command: string | undefined, focused: Pick<Element, "matches"> | null): ElementCommand | undefined =>
  isTyping(focused) ? undefined : ELEMENT_COMMANDS.find((known) => known === command);

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

export const commandOfKey = ({ key, metaKey, ctrlKey, altKey, shiftKey }: Key): "delete" | undefined =>
  (key === "Backspace" || key === "Delete") && !metaKey && !ctrlKey && !altKey && !shiftKey ? "delete" : undefined;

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
