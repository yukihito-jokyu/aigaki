import type { Page } from "../../render/document.ts";
import { createPictures } from "../../render/images.ts";
import type { LaidOut } from "../../render/layout.ts";
import { createPainter } from "../../render/painter.ts";
import type { Engine } from "../../render/paragraph.ts";
import { createScreen } from "../../render/webgl.ts";
import { type View, wheelZoom } from "./view.ts";
import { createViewer } from "./viewer.ts";
import type { Cursor, Zoom } from "./zooming.ts";

type Handlers = { onView: (view: View) => void; onFailure: (failed: boolean) => void };

const WHEEL_PAUSE = 200;

type PinchEvent = UIEvent & Cursor & { scale: number };

export type Stage = ReturnType<typeof openStage>;

export function openStage(host: HTMLElement, engine: Engine, { onView, onFailure }: Handlers) {
  const { CK } = engine;
  const canvas = document.createElement("canvas");
  host.prepend(canvas);
  const paper = CK.parseColorString(getComputedStyle(host).getPropertyValue("--bg-soft").trim());
  const pictures = createPictures(engine.decode);
  const painter = createPainter(engine, pictures);
  const screen = createScreen(CK, canvas);
  const closing = new AbortController();
  let frame = 0;
  let lost = false;

  const draw = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (lost) return;
    const view = viewer.view();
    if (!view) return;
    onView(view);
    const density = devicePixelRatio;
    const pixels = {
      width: Math.round(host.clientWidth * density),
      height: Math.round(host.clientHeight * density),
    };
    if (pixels.width === 0 || pixels.height === 0) return;
    const drawn = screen.draw(pixels, (surface) => painter.draw(surface, paper, view, view.zoom * density, pixels));
    onFailure(!drawn);
    pictures.load().then((arrived) => arrived && redraw());
  };
  const redraw = () => {
    frame ||= requestAnimationFrame(draw);
  };

  const viewer = createViewer(localStorage, painter.show, redraw);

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
  on(canvas, "webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    screen.release();
    onFailure(true);
  });
  on(canvas, "webglcontextrestored", () => {
    lost = false;
    screen.release();
    redraw();
  });
  // WebKit は、参照が残っていない MediaQueryList の change を送らない。
  let density: MediaQueryList;
  const followDensity = () => {
    density = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    density.addEventListener("change", densityChanged, { once: true });
  };
  const densityChanged = () => {
    followDensity();
    redraw();
  };
  followDensity();

  const measure = () => viewer.resize({ width: host.clientWidth, height: host.clientHeight });
  const observer = new ResizeObserver(() => {
    measure();
    draw();
  });
  observer.observe(host);

  return {
    measure,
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
    fit: viewer.fit,
    close() {
      closing.abort();
      density.removeEventListener("change", densityChanged);
      observer.disconnect();
      cancelAnimationFrame(frame);
      pictures.delete();
      painter.delete();
      screen.release();
      canvas.remove();
    },
  };
}
