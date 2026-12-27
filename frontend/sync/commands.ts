export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=radio])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null, covered = false): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  if (isTyping(focused)) return "text";
  return covered ? undefined : "file";
}

const ELEMENT_COMMANDS = ["duplicate", "delete", "group", "ungroup"] as const;
export type ElementCommand = (typeof ELEMENT_COMMANDS)[number];

export const elementCommand = (command: string | undefined, focused: Pick<Element, "matches"> | null): ElementCommand | undefined =>
  isTyping(focused) ? undefined : ELEMENT_COMMANDS.find((known) => known === command);

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

const KEYS = new Map([
  ["backspace", "delete"],
  ["delete", "delete"],
  ["r", "rectangle"],
  ["o", "ellipse"],
  ["l", "line"],
] as const);

export type KeyCommand = typeof KEYS extends Map<unknown, infer Command> ? Command : never;

export const commandOfKey = ({ key, metaKey, ctrlKey, altKey, shiftKey }: Key): KeyCommand | undefined =>
  metaKey || ctrlKey || altKey || shiftKey ? undefined : (KEYS as Map<string, KeyCommand>).get(key.toLowerCase());

export const toolCommand = (command: KeyCommand | undefined, focused: Pick<Element, "matches"> | null, ready: boolean): Exclude<KeyCommand, "delete"> | undefined =>
  !ready || command === "delete" || isTyping(focused) ? undefined : command;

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
