import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Page } from "../../render/document.ts";
import { type Pen, pressedWith, type Step, type Target } from "../tools/pen.ts";
import { begun, drawnTo, simplified, type Stroke, strokeOf, throughAll, traced } from "../tools/pencil.ts";
import type { Piece, Point } from "../tools/selection.ts";
import { toDocument, type View } from "./view.ts";

type Shown = { target?: Target; page?: Page; pieces: Piece[]; view?: View; onStep: (step: Step) => unknown };

export function usePencil(pen: Pen | undefined, { target, page, pieces, view, onStep }: Shown) {
  const latest = useRef<Stroke>(undefined);
  const [shown, setShown] = useState<Stroke>();
  const hold = (stroke: Stroke | undefined) => {
    latest.current = stroke;
    setShown(stroke);
  };
  const held = () => pressedWith(latest.current, pen, page?.id);
  const cancel = () => {
    if (held()) onStep({ pen: {}, selected: [] });
    hold(undefined);
  };
  const drag = (cursor: Point | undefined, pressing: boolean) => {
    const stroke = held();
    const next = stroke && view && drawnTo(stroke, cursor ?? stroke.cursor, view, pressing);
    if (next) hold(next);
    else if (stroke) cancel();
  };
  useLayoutEffect(() => drag(undefined, true), [view]);
  const stroke = pressedWith(shown, pen, page?.id);
  const step = useMemo(() => (stroke && view ? strokeOf(target, stroke, view.zoom, throughAll) : undefined), [target, stroke, view]);
  return {
    step,
    start(cursor: Point) {
      if (!page || !view) return;
      const start = begun(pieces, toDocument(view, cursor), crypto.randomUUID());
      onStep(start);
      hold(traced({ points: [], cursor, page: page.id, pen: start.pen! }, cursor, view));
    },
    drag,
    finish(cursor: Point): Step | undefined {
      drag(cursor, true);
      const stroke = held();
      hold(undefined);
      return stroke && view && strokeOf(target, stroke, view.zoom, simplified);
    },
    cancel,
  };
}
