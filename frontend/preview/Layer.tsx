import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { Size, View } from "../editor/canvas/view.ts";
import type { Engine } from "../render/paragraph.ts";
import { openSurface, type Surface } from "../render/surface.ts";
import { type Motion, motionOf } from "./playing.ts";
import type { Screen } from "./screens.ts";

type LayerProps = {
  engine: Engine;
  screen: Screen;
  place: Size & { zoom: number };
  waiting: boolean;
  motion?: Motion;
  onDrawn: (screen: string) => void;
  onFailure: (failed: boolean) => void;
  onArrived: (motion: Motion) => void;
  ref: Ref<Surface>;
};

export function Layer({ engine, screen, place: { zoom, width, height }, waiting, motion, onDrawn, onFailure, onArrived, ref }: LayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<View>(undefined);
  const [surface, setSurface] = useState<Surface>();

  useEffect(() => {
    const made = openSurface(host.current!, engine, { view: () => view.current, onFailure, onReady: ([screen]) => screen && onDrawn(screen.id) });
    setSurface(made);
    return made.close;
  }, []);

  useImperativeHandle(ref, () => surface!, [surface]);

  useLayoutEffect(() => {
    if (!surface) return;
    view.current = { x: screen.x, y: screen.y, zoom };
    surface.show([screen]);
    surface.redraw();
  }, [surface, screen, zoom]);

  useLayoutEffect(() => {
    if (!motion) return;
    const { next, timing } = motionOf(motion);
    const coming = host.current!.parentElement!.animate(next, timing);
    coming.onfinish = () => onArrived(motion);
    return () => coming.cancel();
  }, [motion]);

  return (
    <div className="screen" style={{ visibility: waiting ? "hidden" : undefined }}>
      <div ref={host} style={{ width, height }} />
    </div>
  );
}
