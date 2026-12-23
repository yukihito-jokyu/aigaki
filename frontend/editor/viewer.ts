import type { Page, Snapshot } from "../render/document.ts";
import { around, type Node, resolve } from "../render/scene.ts";
import { recall, remember } from "./remembered.ts";
import { fit, pan, type Size, type View, zoomTo } from "./view.ts";

export type Viewer = ReturnType<typeof createViewer>;

export function createViewer(storage: Storage, onChange: (view: View) => void) {
  let size: Size | undefined;
  let shown: { fileId: string; page: Page; nodes: Node[] } | undefined;
  let view: View | undefined;

  const start = () => {
    if (view || !size || !shown) return;
    view = recall(storage, shown.fileId, shown.page.id) ?? fit(around(shown.nodes), size);
    onChange(view);
  };

  const change = (next: (view: View, size: Size) => View) => {
    if (!view || !size || !shown) return;
    view = next(view, size);
    remember(storage, shown.fileId, shown.page.id, view);
    onChange(view);
  };

  return {
    show({ document }: Snapshot): Node[] {
      const page = document.pages?.[0];
      if (page?.id !== shown?.page.id) view = undefined;
      shown = page && { fileId: document.id, page, nodes: resolve(document, page) };
      start();
      return shown?.nodes ?? [];
    },
    resize(next: Size) {
      size = next;
      start();
    },
    view: () => view,
    pan: (dx: number, dy: number) => change((view) => pan(view, dx, dy)),
    zoomBy: (factor: number, at: { x: number; y: number }) => change((view) => zoomTo(view, view.zoom * factor, at)),
    actualSize: () => change((view, size) => zoomTo(view, 1, { x: size.width / 2, y: size.height / 2 })),
    fit: () => change((_, size) => fit(around(shown!.nodes), size)),
  };
}
