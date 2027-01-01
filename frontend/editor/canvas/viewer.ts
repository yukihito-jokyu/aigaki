import type { Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { type Node, type Rect, resolve } from "../../render/scene.ts";
import { recall, remember } from "./remembered.ts";
import { bring, center, fit, nextZoom, type Point, pan, type Size, type View, zoomTo } from "./view.ts";
import type { Zoom } from "./zooming.ts";

export type Kept = { fileId: string; pageId: string; view: View };

export function createViewer(storage: Storage, paint: (nodes: Node[]) => Rect | undefined, onChange: (view: View) => void, kept?: Kept) {
  let size: Size | undefined;
  let shown: { fileId: string; page: Page; content: Rect | undefined } | undefined;
  let view: View | undefined;

  const start = () => {
    if (view || !size || !shown) return;
    const { fileId, page } = shown;
    const before = kept?.fileId === fileId && kept.pageId === page.id ? kept.view : undefined;
    kept = undefined;
    view = before ?? recall(storage, fileId, page.id) ?? fit(shown.content, size);
    onChange(view);
  };

  const change = (next: (view: View, size: Size) => View) => {
    if (!view || !size || !shown) return;
    view = next(view, size);
    remember(storage, shown.fileId, shown.page.id, view);
    onChange(view);
  };

  return {
    show({ document }: { document: LaidOut }, page: Page | undefined) {
      if (document.id !== shown?.fileId || page?.id !== shown?.page.id) view = undefined;
      const content = paint(page ? resolve(document, page) : []);
      shown = page && { fileId: document.id, page, content };
      start();
    },
    resize(next: Size) {
      size = next;
      start();
    },
    view: () => view,
    kept: (): Kept | undefined => shown && view && { fileId: shown.fileId, pageId: shown.page.id, view },
    pan: (dx: number, dy: number) => change((view) => pan(view, dx, dy)),
    zoomBy: (factor: number, at: Point) => change((view) => zoomTo(view, view.zoom * factor, at)),
    zoomStep: (direction: Zoom, at?: Point) =>
      change((view, size) => zoomTo(view, nextZoom(view.zoom, direction), at ?? center(size))),
    actualSize: () => change((view, size) => zoomTo(view, 1, center(size))),
    bring: (rect: Rect) => change((view, size) => bring(rect, view, size)),
    fit: (content = shown?.content) => change((_, size) => fit(content, size)),
  };
}
