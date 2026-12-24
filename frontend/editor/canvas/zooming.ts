export type Zoom = "zoomIn" | "zoomOut";
export type Cursor = { clientX: number; clientY: number };

export function zoomToRun(command: string, covered: boolean): Zoom | undefined {
  return !covered && (command === "zoomIn" || command === "zoomOut") ? command : undefined;
}

export function followCursor(page: EventTarget): () => Cursor | undefined {
  let cursor: Cursor | undefined;
  page.addEventListener("mousemove", (event) => {
    cursor = event as MouseEvent;
  });
  page.addEventListener("mouseleave", () => {
    cursor = undefined;
  });
  return () => cursor;
}
