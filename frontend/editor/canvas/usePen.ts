import { useMemo, useState } from "react";
import type { Contents, Page } from "../../render/document.ts";
import { dragTo } from "../tools/gestures.ts";
import { type Pen, type PenPress, penPressAt, pressedWith, pulledTo, type Step, stepOf, targetOf } from "../tools/pen.ts";
import type { Piece, Point } from "../tools/selection.ts";

type Shown = { document: Contents; page?: Page; pieces: Piece[]; selected: string[]; zoom?: number };

export function usePen(pen: Pen | undefined, { document, page, pieces, selected, zoom }: Shown) {
  const [pressed, setPress] = useState<PenPress & { page: string; pen?: Pen }>();
  const press = pressedWith(pressed, pen, page?.id);
  if (press !== pressed) setPress(press);
  const target = useMemo(() => pen && targetOf(document, pieces, selected, pen), [document, pieces, selected, pen]);
  const step = useMemo(() => (pen && press && zoom ? stepOf(target, pen, press, zoom) : undefined), [target, pen, press, zoom]);
  return {
    target,
    step,
    start(at: Point) {
      if (page && zoom) setPress({ ...penPressAt(target, pieces, at, zoom, crypto.randomUUID()), page: page.id, pen });
    },
    drag(at: Point, held: boolean) {
      if (press && zoom) setPress(pulledTo(press, at, zoom, held));
    },
    finish(at: Point): Step | undefined {
      setPress(undefined);
      return pen && press && zoom ? stepOf(target, pen, dragTo(press, at, zoom), zoom) : undefined;
    },
    cancel: () => setPress(undefined),
  };
}
