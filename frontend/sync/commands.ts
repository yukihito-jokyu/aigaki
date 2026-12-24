export function undoTarget(command: string, focused: Pick<Element, "matches"> | null): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  return focused?.matches("input:not([type=color])") ? "text" : "file";
}
