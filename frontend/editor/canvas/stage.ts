import type { Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import { openSurface } from "../../render/surface.ts";
import { type View, wheelZoom } from "./view.ts";
import { createViewer, type Kept } from "./viewer.ts";
import type { Cursor, Zoom } from "./zooming.ts";

type Handlers = { kept?: Kept; onView: (view: View) => void; onFailure: (failed: boolean) => void };

const WHEEL_PAUSE = 200;

type PinchEvent = UIEvent & Cursor & { scale: number };

export type Stage = ReturnType<typeof openStage>;

export function openStage(host: HTMLElement, engine: Engine, { kept, onView, onFailure }: Handlers) {
  const { canvas, show, draw, redraw, close } = openSurface(host, engine, {
    view: () => {
      const view = viewer.view();
      if (view) onView(view);
      return view;
    },
    onFailure,
  });
  const closing = new AbortController();
  const viewer = createViewer(localStorage, show, redraw, kept);

  const on = <E extends Event>(target: EventTarget, type: string, handle: (event: E) => void) =>
    target.addEventListener(type, (event) => handle(event as E), { passive: false, signal: closing.signal });

  const inCanvas = ({ clientX, clientY }: Cursor) => {
    const { left, top } = canvas.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };

  let zooming = false;
  let wheeled = -Infinity;
  on<WheelEvent>(host, "wheel", (event) => {
    event.preventDefault();
    if (event.timeStamp - wheeled > WHEEL_PAUSE) zooming = event.metaKey;
    wheeled = event.timeStamp;
    if (zooming) viewer.zoomBy(wheelZoom(event.deltaY), inCanvas(event));
    else viewer.pan(event.deltaX, event.deltaY);
  });
  let pinched = 1;
  on(canvas, "gesturestart", (event) => {
    event.preventDefault();
    pinched = 1;
  });
  on<PinchEvent>(canvas, "gesturechange", (event) => {
    event.preventDefault();
    viewer.zoomBy(event.scale / pinched, inCanvas(event));
    pinched = event.scale;
  });

  const observer = new ResizeObserver(() => {
    viewer.resize({ width: host.clientWidth, height: host.clientHeight });
    draw();
  });
  observer.observe(host);

  return {
    show(snapshot: { document: LaidOut }, page: Page | undefined) {
      try {
        viewer.show(snapshot, page);
        redraw();
      } catch {
        onFailure(true);
      }
    },
    zoomStep(direction: Zoom, cursor?: Cursor) {
      const over = cursor && document.elementFromPoint(cursor.clientX, cursor.clientY) === canvas;
      viewer.zoomStep(direction, over ? inCanvas(cursor) : undefined);
    },
    actualSize: viewer.actualSize,
    bring: viewer.bring,
    fit: viewer.fit,
    close() {
      closing.abort();
      observer.disconnect();
      close();
      return viewer.kept();
    },
  };
}
