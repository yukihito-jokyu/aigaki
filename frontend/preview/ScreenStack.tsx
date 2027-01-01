import { type MouseEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Size } from "../editor/canvas/view.ts";
import type { LaidOut } from "../render/layout.ts";
import type { Engine } from "../render/paragraph.ts";
import type { Point, Rect } from "../render/scene.ts";
import { boxOf, type Drawn, Layer, SHADE } from "./Layer.tsx";
import { arrived, documentNow, drew, frontOf, hovers, isWaiting, motionIn, motionOf, type Playing, pressed, released, waited, wheeled, whenSlow } from "./playing.ts";
import { clickAt, hoverAt, type Old, outlineOf, placed, pointIn, type Screen, type Spot, screenOf, scrolledTo, scrollersAt } from "./screens.ts";

type ScreenStackProps = {
  engine: Engine;
  playing: Playing;
  room: Size;
  area: RefObject<HTMLElement | null>;
  step: (next: (now: Playing) => Playing) => void;
  onFailure: (layer: number, failed: boolean) => void;
};

export function ScreenStack({ engine, playing, room, area, step, onFailure }: ScreenStackProps) {
  const still = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<Point>(undefined);
  const drawn = useRef<(Drawn | null | undefined)[]>([]);
  const [old, setOld] = useState<Old>();
  const [deepest, setDeepest] = useState(1);
  const { design, layers } = playing;
  const document = documentNow(playing);
  if (layers.length > deepest) setDeepest(layers.length);
  const front = frontOf(playing);
  const motion = motionIn(playing);
  const waiting = isWaiting(playing);
  const replacing = motion?.way === "replace" ? motion : undefined;
  const screens = (document: LaidOut) => layers.map((id) => (id === front ? document : design.document).elements![id]!);
  const { base, whole, leaving, places } = placed(screens(document), room, replacing && old);
  const spot = places.at(-1)!;
  const frontDrawn = () => drawn.current[layers.length - 1];
  const inWhole = (rect: Rect) => ({ ...rect, x: rect.x - whole.x, y: rect.y - whole.y });

  useLayoutEffect(() => {
    if (!replacing || waiting) return;
    const { old, timing } = motionOf(replacing);
    const leaving = still.current!.parentElement!.animate(old, timing);
    return () => leaving.cancel();
  }, [replacing, waiting]);

  useEffect(() => {
    if (waiting) return whenSlow(() => step(waited));
  }, [front, waiting]);

  const inArea = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const { left, top } = area.current!.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };
  const pressedAt = (event: MouseEvent) => {
    const seen = frontDrawn();
    return seen ? clickAt(document, seen.shown, pointIn(seen.screen, spot, inArea(event)), spot.zoom) : undefined;
  };
  const look = () => {
    const seen = frontDrawn();
    if (playing.phase.is !== "ready" || !seen) return;
    const hoveredIn = (document: LaidOut, shown: Screen, spot: Spot) => pointer.current && hoverAt(design, document, shown, pointIn(shown, spot, pointer.current), spot.zoom);
    const over = hoveredIn(document, seen.shown, spot);
    const plain = () => hoveredIn(design.document, scrolledTo(design.document, screenOf(design.document, front), playing.scrolled[front]), placed(screens(design.document), room).places.at(-1)!);
    const next = hovers(playing, over, plain);
    if (next !== playing) step((now) => (now === playing ? next : now));
  };
  useEffect(look);
  const freeze = () => {
    const copy = still.current!;
    const pixels = (length: number) => Math.round(length * devicePixelRatio);
    const inPixels = (rect: Rect): Rect => {
      const { x, y, width, height } = inWhole(rect);
      return { x: pixels(x), y: pixels(y), width: pixels(width), height: pixels(height) };
    };
    copy.width = pixels(whole.width);
    copy.height = pixels(whole.height);
    const context = copy.getContext("2d")!;
    context.fillStyle = SHADE;
    places.forEach(({ place, behind }, layer) => {
      const { canvas, draw } = drawn.current[layer]!.surface;
      const { x, y } = inPixels(place);
      if (behind) context.fill(new Path2D(outlineOf(behind.map(inPixels))));
      // WebGL の絵は、描いたのと同じ処理の中でしか写せない。
      draw();
      context.drawImage(canvas, x, y);
    });
    setOld({ base, whole });
  };
  const press = (event: MouseEvent) => {
    const id = pressedAt(event);
    step((now) => pressed(now, id));
  };
  const release = (event: MouseEvent) => {
    const id = pressedAt(event);
    if (motionIn(released(playing, id))?.way === "replace") freeze();
    step((now) => released(now, id));
  };

  useEffect(() => {
    const { current } = area;
    const move = (event: PointerEvent) => {
      pointer.current = event.type === "pointerleave" ? undefined : inArea(event);
      look();
    };
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      const seen = frontDrawn();
      if (!seen) return;
      pointer.current = inArea(event);
      const at = pointIn(seen.screen, spot, pointer.current);
      step((now) => wheeled(now, event, spot.zoom, (direction) => scrollersAt(document, seen.screen, now.scrolled[front], at, direction)));
    };
    const ending = new AbortController();
    const { signal } = ending;
    current!.addEventListener("pointermove", move, { signal });
    current!.addEventListener("pointerleave", move, { signal });
    current!.addEventListener("wheel", scroll, { passive: false, signal });
    return () => ending.abort();
  });

  return (
    <>
      <div className="plate" style={boxOf(base)} />
      <div className="screens" style={boxOf(whole)} onPointerDown={press} onClick={release}>
        <div className="screen" hidden={!replacing}>
          <canvas ref={still} style={boxOf(inWhole(leaving))} />
        </div>
        {Array.from({ length: deepest }, (_, layer) => {
          const id = layers[layer];
          const { zoom, place, behind } = places[layer] ?? {};
          const isFront = layer === layers.length - 1;
          return (
            <Layer
              key={layer}
              engine={engine}
              design={design}
              document={id === front ? document : design.document}
              id={id}
              scrolled={id === undefined ? undefined : playing.scrolled[id]}
              place={place && inWhole(place)}
              zoom={zoom}
              behind={behind?.map(inWhole)}
              waiting={isFront && waiting}
              motion={isFront && !waiting ? motion : undefined}
              onDrawn={(id) => step((now) => drew(now, layer, id))}
              onFailure={(failed) => onFailure(layer, failed)}
              onArrived={(motion) => step((now) => arrived(now, motion))}
              ref={(made) => {
                drawn.current[layer] = made;
              }}
            />
          );
        })}
      </div>
    </>
  );
}
