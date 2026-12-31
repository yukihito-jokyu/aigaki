import { type MouseEvent, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Size } from "../editor/canvas/view.ts";
import type { Engine } from "../render/paragraph.ts";
import type { Surface } from "../render/surface.ts";
import { Layer } from "./Layer.tsx";
import { arrived, drew, frontOf, isWaiting, motionIn, motionOf, type Playing, pressed, released, wheeled, whenSlow } from "./playing.ts";
import { clickAt, placed, screenOf, scrolledTo, scrollersAt } from "./screens.ts";

type StageProps = {
  engine: Engine;
  playing: Playing;
  room: Size;
  area: RefObject<HTMLElement | null>;
  step: (next: (now: Playing) => Playing) => void;
  onFailure: (failed: boolean) => void;
};

export function Stage({ engine, playing, room, area, step, onFailure }: StageProps) {
  const still = useRef<HTMLCanvasElement>(null);
  const surface = useRef<Surface>(null);
  const [oldSize, setOldSize] = useState<Size>();
  const { document } = playing;
  const front = frontOf(playing);
  const scrolled = playing.scrolled[front];
  const screen = useMemo(() => screenOf(document, front), [document, front]);
  const shown = useMemo(() => scrolledTo(document, screen, scrolled), [document, screen, scrolled]);
  const motion = motionIn(playing);
  const waiting = isWaiting(playing);
  const place = placed(shown, room, motion && oldSize);
  const { zoom } = place;

  useLayoutEffect(() => {
    if (!motion || waiting) return;
    const { old, timing } = motionOf(motion);
    const leaving = still.current!.parentElement!.animate(old, timing);
    return () => leaving.cancel();
  }, [motion, waiting]);

  useEffect(() => {
    if (waiting) return whenSlow(() => step((now) => drew(now, frontOf(now))));
  }, [front, waiting]);

  const at = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const { left, top } = surface.current!.canvas.getBoundingClientRect();
    return { x: screen.x + (clientX - left) / zoom, y: screen.y + (clientY - top) / zoom };
  };
  const pressedAt = (event: MouseEvent) => clickAt(document, shown, at(event), zoom);
  const freeze = () => {
    const [copy, { canvas, draw }] = [still.current!, surface.current!];
    // WebGL の絵は、描いたのと同じ処理の中でしか写せない。
    draw();
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext("2d")!.drawImage(canvas, 0, 0);
    setOldSize(place.size);
  };
  const press = (event: MouseEvent) => {
    if (!surface.current) return;
    const id = pressedAt(event);
    step((now) => pressed(now, id));
  };
  const release = (event: MouseEvent) => {
    if (!surface.current) return;
    const id = pressedAt(event);
    if (released(playing, id) !== playing) freeze();
    step((now) => released(now, id));
  };

  useEffect(() => {
    const { current } = area;
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      if (!surface.current) return;
      const pointed = at(event);
      step((now) => wheeled(now, event, zoom, (direction) => scrollersAt(document, screen, now.scrolled[front], pointed, direction)));
    };
    current!.addEventListener("wheel", scroll, { passive: false });
    return () => current!.removeEventListener("wheel", scroll);
  });

  return (
    <div className="screens" style={place.frame} onPointerDown={press} onClick={release}>
      <div className="screen" hidden={!motion}>
        <canvas ref={still} style={oldSize} />
      </div>
      <Layer
        engine={engine}
        screen={shown}
        place={{ zoom, ...place.size }}
        waiting={waiting}
        motion={waiting ? undefined : motion}
        onDrawn={(id) => step((now) => drew(now, id))}
        onFailure={onFailure}
        onArrived={(motion) => step((now) => arrived(now, motion))}
        ref={surface}
      />
    </div>
  );
}
