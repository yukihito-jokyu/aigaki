import { useMemo, useState } from "react";
import type { Contents, Page } from "../../render/document.ts";
import { dragInView } from "../tools/gestures.ts";
import { type Pen, type PenHeld, penPressAt, pressedWith, pulledTo, type Step, stepOf, targetOf } from "../tools/pen.ts";
import type { Piece, Point } from "../tools/selection.ts";
import { toDocument, type View } from "./view.ts";

type Shown = { document: Contents; page?: Page; pieces: Piece[]; selected: string[]; view?: View };

export function usePen(pen: Pen | undefined, { document, page, pieces, selected, view }: Shown) {
  const [pressed, setHeld] = useState<PenHeld>();
  const held = pressedWith(pressed, pen, page?.id);
  if (held !== pressed) setHeld(held);
  const target = useMemo(() => pen && targetOf(document, pieces, selected, pen), [document, pieces, selected, pen]);
  const stepAt = (now: PenHeld | undefined) => (pen && now && view ? stepOf(target, pen, dragInView(now, view), view.zoom) : undefined);
  const step = useMemo(() => stepAt(held), [target, pen, held, view]);
  return {
    target,
    step,
    start(cursor: Point) {
      if (page && view) setHeld({ press: penPressAt(target, pieces, toDocument(view, cursor), view.zoom, crypto.randomUUID()), cursor, page: page.id, pen });
    },
    drag(cursor: Point, pressing: boolean) {
      if (held) setHeld(pulledTo(held, cursor, pressing));
    },
    finish(cursor: Point): Step | undefined {
      setHeld(undefined);
      return stepAt(held && pulledTo(held, cursor, true));
    },
    cancel: () => setHeld(undefined),
  };
}
