import { createPictures } from "./images.ts";
import { createPainter } from "./painter.ts";
import type { Engine } from "./paragraph.ts";
import type { ImageNode, Node, Point } from "./scene.ts";
import { createScreen } from "./webgl.ts";

type Handlers = { view: () => (Point & { zoom: number }) | undefined; onFailure: (failed: boolean) => void; onReady?: (nodes: Node[]) => void };

export type Surface = ReturnType<typeof openSurface>;

export function openSurface(host: HTMLElement, engine: Engine, { view: viewNow, onFailure, onReady }: Handlers) {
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
  let shown: Node[] = [];
  let painted = shown;

  const draw = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (lost) return;
    const view = viewNow();
    if (!view) return;
    const density = devicePixelRatio;
    const pixels = {
      width: Math.round(host.clientWidth * density),
      height: Math.round(host.clientHeight * density),
    };
    if (pixels.width === 0 || pixels.height === 0) return;
    const drawn = screen.draw(pixels, (surface) => painter.draw(surface, paper, view, view.zoom * density, pixels));
    onFailure(!drawn);
    if (drawn) painted = shown;
    pictures.load().then((arrived) => {
      if (arrived) redraw();
      else if (pictures.settled() && !lost && !closing.signal.aborted) onReady?.(painted);
    });
  };
  const redraw = () => {
    frame ||= requestAnimationFrame(draw);
  };

  canvas.addEventListener(
    "webglcontextlost",
    (event) => {
      event.preventDefault();
      lost = true;
      screen.release();
      onFailure(true);
    },
    { signal: closing.signal },
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      lost = false;
      screen.release();
      redraw();
    },
    { signal: closing.signal },
  );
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

  return {
    canvas,
    show(nodes: Node[], soon?: ImageNode[]) {
      shown = nodes;
      return painter.show(nodes, soon);
    },
    draw,
    redraw,
    close() {
      closing.abort();
      density.removeEventListener("change", densityChanged);
      cancelAnimationFrame(frame);
      pictures.delete();
      painter.delete();
      screen.close();
      canvas.remove();
    },
  };
}
