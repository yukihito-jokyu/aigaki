export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=color])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  return isTyping(focused) ? "text" : "file";
}
