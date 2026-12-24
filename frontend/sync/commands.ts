export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=color])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  return isTyping(focused) ? "text" : "file";
}

export const elementCommand = (command: string | undefined, focused: Pick<Element, "matches"> | null): "duplicate" | "delete" | undefined =>
  (command === "duplicate" || command === "delete") && !isTyping(focused) ? command : undefined;

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

export const commandOfKey = ({ key, metaKey, ctrlKey, altKey, shiftKey }: Key): "delete" | undefined =>
  (key === "Backspace" || key === "Delete") && !metaKey && !ctrlKey && !altKey && !shiftKey ? "delete" : undefined;
