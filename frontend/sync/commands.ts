export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=radio])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null, covered = false): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  if (isTyping(focused)) return "text";
  return covered ? undefined : "file";
}

type Shown = { activeElement: Pick<Element, "matches"> | null; querySelector: (selectors: string) => unknown };

const HOLDING_KEYS = ":is(.menu-outside, .ghost, [role=dialog], :popover-open)";

const canvasHasKeys = (page: Shown) => !isTyping(page.activeElement) && !page.querySelector(HOLDING_KEYS);

const ELEMENT_COMMANDS = ["duplicate", "delete", "group", "ungroup"] as const;
export type ElementCommand = (typeof ELEMENT_COMMANDS)[number];

export const elementCommand = (command: string | undefined, page: Shown): ElementCommand | undefined =>
  canvasHasKeys(page) ? ELEMENT_COMMANDS.find((known) => known === command) : undefined;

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

export const toolCommand = (command: KeyCommand | undefined, page: Shown, ready: boolean): Exclude<KeyCommand, "delete"> | undefined =>
  ready && command !== "delete" && canvasHasKeys(page) ? command : undefined;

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
