export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=radio]), textarea");

export function leaveDraft(focused: Pick<HTMLElement, "matches" | "blur"> | null) {
  if (isTyping(focused) && !focused!.matches("dialog *, [role=combobox]")) focused!.blur();
}

export function dropSelectedText(page: Pick<Document, "activeElement" | "getSelection">) {
  if (!isTyping(page.activeElement)) page.getSelection()?.empty();
}

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null, covered = false): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  if (isTyping(focused)) return "text";
  return covered ? undefined : "file";
}

type Shown = { activeElement: Pick<Element, "matches"> | null; querySelector: (selectors: string) => unknown; getSelection: () => Pick<Selection, "type"> | null };

const HOLDING_KEYS = ":is(.menu-outside, .ghost, .preview, dialog, [role=dialog], :popover-open)";

const canvasHasKeys = (page: Shown) => !isTyping(page.activeElement) && !page.querySelector(HOLDING_KEYS);

const ELEMENT_COMMANDS = ["duplicate", "delete", "group", "ungroup", "copy", "paste"] as const;
export type ElementCommand = (typeof ELEMENT_COMMANDS)[number];

export const elementCommand = (command: string | undefined, page: Shown): ElementCommand | undefined =>
  canvasHasKeys(page) && !(command === "copy" && page.getSelection()?.type === "Range") ? ELEMENT_COMMANDS.find((known) => known === command) : undefined;

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

const KEYS = new Map([
  ["backspace", "delete"],
  ["delete", "delete"],
  ["r", "rectangle"],
  ["o", "ellipse"],
  ["l", "line"],
  ["⌘c", "copy"],
  ["⌘v", "paste"],
] as const);

export type KeyCommand = typeof KEYS extends Map<unknown, infer Command> ? Command : never;

const isHeld = ({ metaKey, ctrlKey, altKey, shiftKey }: Key) => metaKey || ctrlKey || altKey || shiftKey;

export const commandOfKey = ({ key, metaKey, ctrlKey, altKey, shiftKey }: Key): KeyCommand | undefined =>
  ctrlKey || altKey || shiftKey ? undefined : (KEYS as Map<string, KeyCommand>).get((metaKey ? "⌘" : "") + key.toLowerCase());

export const toolCommand = (command: KeyCommand | undefined, page: Shown): Exclude<KeyCommand, ElementCommand> | undefined =>
  canvasHasKeys(page) && !ELEMENT_COMMANDS.some((known) => known === command) ? (command as Exclude<KeyCommand, ElementCommand>) : undefined;

type Pressed = Key & Pick<KeyboardEvent, "keyCode" | "isComposing" | "defaultPrevented" | "repeat">;

const isPlain = (event: Pressed) => !(event.repeat || isHeld(event) || event.keyCode === 229 || event.isComposing || event.defaultPrevented);

export const endsPreview = (event: Pressed): boolean => event.key === "Escape" && isPlain(event);

export function leavesPen(event: Pressed, focused: Pick<Element, "matches"> | null, menu: boolean): boolean {
  if (menu || isTyping(focused) || !isPlain(event)) return false;
  return event.key === "Escape" || (event.key === "Enter" && (!focused || focused.matches("body")));
}

type Page = EventTarget & Pick<Document, "activeElement" | "execCommand">;

export function undoInField(command: string, page: Page) {
  const focused = page.activeElement;
  let done = false;
  const refuseOthers = (event: Event) => {
    if (event.target === focused) done = true;
    else event.preventDefault();
  };
  page.addEventListener("beforeinput", refuseOthers);
  if (page.execCommand(command) && !done) page.execCommand(command === "undo" ? "redo" : "undo");
  page.removeEventListener("beforeinput", refuseOthers);
}

export function followConversion(page: EventTarget): () => boolean {
  let converting = false;
  page.addEventListener("compositionstart", () => {
    converting = true;
  });
  for (const type of ["compositionend", "focusout"])
    page.addEventListener(type, () => {
      converting = false;
    });
  return () => converting;
}

export function dropStrayPresses(page: Document) {
  let presses: (Element | null | undefined)[] = [];
  let started: Element | null = null;
  const pressedOn = (event: Event) => {
    const { clientX, clientY } = event as MouseEvent;
    const target = event.target as Element;
    const shown = target.matches(".menu-outside") ? page.elementsFromPoint(clientX, clientY)[1] : target;
    return shown?.closest("button, label, [role=option]");
  };
  const remember = (event: Event) => {
    presses = [pressedOn(event), ...presses];
  };
  const press = (event: Event) => {
    const { detail } = event as MouseEvent;
    const first = presses[Math.min(detail, presses.length) - 1];
    if (detail === 1) presses = presses.slice(0, 1);
    if (detail < 2 || pressedOn(event) === first) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const hold = (event: Event) => {
    const { key, code, ctrlKey, repeat } = event as KeyboardEvent;
    const target = event.target as Element;
    if (!repeat) started = target.closest("button") ? null : target;
    else if ((key === "Enter" || code === "Space" || ctrlKey) && target !== started) event.preventDefault();
  };
  page.addEventListener("pointerdown", remember, true);
  page.defaultView!.addEventListener("blur", () => {
    presses = [];
  });
  for (const type of ["click", "dblclick"]) page.addEventListener(type, press, true);
  page.addEventListener("keydown", hold, true);
}
