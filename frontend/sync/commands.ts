export function undoTarget(command: string, focused: object | null): "text" | "file" | undefined {
  if (command !== "undo" && command !== "redo") return undefined;
  return focused && "type" in focused && focused.type === "text" ? "text" : "file";
}
