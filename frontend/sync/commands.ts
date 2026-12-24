export const isTyping = (focused: Pick<Element, "matches"> | null) => !!focused?.matches("input:not([type=color])");

export function undoTarget(command: string, focused: Pick<Element, "matches"> | null, covered = false): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  if (isTyping(focused)) return "text";
  return covered ? undefined : "file";
}
