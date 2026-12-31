import { type MouseEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Size } from "../editor/canvas/view.ts";
import type { Engine } from "../render/paragraph.ts";
import type { Rect } from "../render/scene.ts";
import { boxOf, type Drawn, Layer, SHADE } from "./Layer.tsx";
import { arrived, drew, frontOf, isWaiting, motionIn, motionOf, type Playing, pressed, released, wheeled, whenSlow } from "./playing.ts";
import { clickAt, placed, scrollersAt } from "./screens.ts";

type StageProps = {
  engine: Engine;
  playing: Playing;
  room: Size;
  area: RefObject<HTMLElement | null>;
  step: (next: (now: Playing) => Playing) => void;
  onFailure: (layer: number, failed: boolean) => void;
};

export function Stage({ engine, playing, room, area, step, onFailure }: StageProps) {
  const still = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<(Drawn | null | undefined)[]>([]);
  const [old, setOld] = useState<Size>();
  const [deepest, setDeepest] = useState(1);
  const { document, layers } = playing;
  if (layers.length > deepest) setDeepest(layers.length);
  const front = frontOf(playing);
  const motion = motionIn(playing);
  const waiting = isWaiting(playing);
  const replacing = motion?.way === "replace" ? motion : undefined;
  const { base, whole, leaving, places } = placed(layers.map((id) => document.elements![id]!), room, replacing && old);
  const { zoom, place } = places.at(-1)!;
  const inWhole = (rect: Rect) => ({ ...rect, x: rect.x - whole.x, y: rect.y - whole.y });

  useLayoutEffect(() => {
    if (!replacing || waiting) return;
    const { old, timing } = motionOf(replacing);
    const leaving = still.current!.parentElement!.animate(old, timing);
    return () => leaving.cancel();
  }, [replacing, waiting]);

  useEffect(() => {
    if (waiting) return whenSlow(() => step((now) => drew(now, frontOf(now))));
  }, [front, waiting]);

  const pointed = ({ clientX, clientY }: { clientX: number; clientY: number }, { screen }: Drawn) => {
    const { left, top } = area.current!.getBoundingClientRect();
    return { x: screen.x + (clientX - left - place.x) / zoom, y: screen.y + (clientY - top - place.y) / zoom };
  };
  const pressedAt = (event: MouseEvent) => {
    const seen = drawn.current[layers.length - 1];
    return seen ? clickAt(document, seen.shown, pointed(event, seen), zoom) : undefined;
  };
  const freeze = () => {
    const copy = still.current!;
    const pixels = (length: number) => Math.round(length * devicePixelRatio);
    copy.width = pixels(whole.width);
    copy.height = pixels(whole.height);
    const context = copy.getContext("2d")!;
    context.fillStyle = SHADE;
    places.forEach(({ place, behind }, layer) => {
      const { canvas, draw } = drawn.current[layer]!.surface;
      const [at, dark] = [inWhole(place), behind && inWhole(behind)];
      if (dark) context.fillRect(pixels(dark.x), pixels(dark.y), pixels(dark.width), pixels(dark.height));
      // WebGL の絵は、描いたのと同じ処理の中でしか写せない。
      draw();
      context.drawImage(canvas, pixels(at.x), pixels(at.y));
    });
    setOld(whole);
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
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      const seen = drawn.current[layers.length - 1];
      if (!seen) return;
      const at = pointed(event, seen);
      step((now) => wheeled(now, event, zoom, (direction) => scrollersAt(document, seen.screen, now.scrolled[front], at, direction)));
    };
    current!.addEventListener("wheel", scroll, { passive: false });
    return () => current!.removeEventListener("wheel", scroll);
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
              document={document}
              id={id}
              scrolled={id === undefined ? undefined : playing.scrolled[id]}
              place={place && inWhole(place)}
              zoom={zoom}
              behind={behind && inWhole(behind)}
              waiting={isFront && waiting}
              motion={isFront && !waiting ? motion : undefined}
              onDrawn={(id) => step((now) => drew(now, id))}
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
