import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { View } from "../editor/canvas/view.ts";
import type { LaidOut } from "../render/layout.ts";
import type { Engine } from "../render/paragraph.ts";
import type { Rect } from "../render/scene.ts";
import { openSurface, type Surface } from "../render/surface.ts";
import type { Design } from "./design.ts";
import { type Motion, motionOf } from "./playing.ts";
import { comingIn, outlineOf, type Screen, type Scrolled, screenOf, scrolledTo } from "./screens.ts";

export const SHADE = "rgba(29, 36, 51, 0.45)";

export type Drawn = { surface: Surface; screen: Screen; shown: Screen };

type LayerProps = {
  engine: Engine;
  design: Design;
  document: LaidOut;
  id?: string;
  scrolled?: Scrolled;
  place?: Rect;
  zoom?: number;
  behind?: Rect[];
  waiting: boolean;
  motion?: Motion;
  onDrawn: (screen: string) => void;
  onFailure: (failed: boolean) => void;
  onArrived: (motion: Motion) => void;
  ref: Ref<Drawn | undefined>;
};

export const boxOf = ({ x: left, y: top, width, height }: Rect) => ({ left, top, width, height });

export function Layer({ engine, design, document, id, scrolled, place, zoom = 1, behind, waiting, motion, onDrawn, onFailure, onArrived, ref }: LayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const dark = useRef<HTMLDivElement>(null);
  const view = useRef<View>(undefined);
  const [surface, setSurface] = useState<Surface>();
  const screen = useMemo(() => (id === undefined ? undefined : screenOf(document, id)), [document, id]);
  const shown = useMemo(() => screen && scrolledTo(document, screen, scrolled), [document, screen, scrolled]);
  const coming = useMemo(() => (id === undefined ? [] : comingIn(design, id)), [design, id]);
  const visibility = waiting ? "hidden" : undefined;

  useEffect(() => {
    const made = openSurface(host.current!, engine, { view: () => view.current, onFailure, onReady: ([screen]) => screen && onDrawn(screen.id) });
    setSurface(made);
    return made.close;
  }, []);

  useImperativeHandle(ref, () => (surface && screen && shown ? { surface, screen, shown } : undefined), [surface, screen, shown]);

  useLayoutEffect(() => {
    if (!surface || !shown) return;
    view.current = { x: shown.x, y: shown.y, zoom };
    surface.show([shown], coming);
    surface.redraw();
  }, [surface, shown, coming, zoom]);

  useLayoutEffect(() => {
    if (!motion) return;
    const { next, shade, timing } = motionOf(motion);
    const coming = host.current!.parentElement!.animate(next, timing);
    const darkening = dark.current?.animate(shade, timing);
    coming.onfinish = () => onArrived(motion);
    return () => {
      coming.cancel();
      darkening?.cancel();
    };
  }, [motion]);

  return (
    <>
      {behind && <div ref={dark} className="shade" style={{ clipPath: `path("${outlineOf(behind)}")`, background: SHADE, visibility }} />}
      <div className={behind ? "screen over" : "screen"} hidden={!shown} style={{ visibility }}>
        <div ref={host} style={place && boxOf(place)} />
      </div>
    </>
  );
}
