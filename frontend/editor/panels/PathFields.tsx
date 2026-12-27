import { cents } from "../../render/path.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import { canClose, closing, type Pen, pointOf, type Step, type Target } from "../tools/pen.ts";
import { Field } from "./Field.tsx";
import { readPosition } from "./values.ts";

type PathFieldsProps = { target: Target; pen: Pen; edits: Editing; onStep: (step: Step) => Sent | undefined };

export function PathFields({ target, pen, edits, onStep }: PathFieldsProps) {
  const at = pointOf(target);
  const point = target.shape.points[target.point ?? -1];
  const step = (next: Step) => void onStep(next)?.catch(() => {});
  return (
    <>
      {at && point && (
        <section key={target.point}>
          <h2>選んだ点</h2>
          <div className="two">
            <Field label="X" value={cents(point.x)} edits={edits} read={readPosition} onSave={(x) => onStep({ edit: { at, move: { x } } })} />
            <Field label="Y" value={cents(point.y)} edits={edits} read={readPosition} onSave={(y) => onStep({ edit: { at, move: { y } } })} />
          </div>
          <div className="segments" role="group" aria-label="点の種類">
            <button type="button" tabIndex={0} aria-pressed={!point.smooth} onClick={() => step({ edit: { at, smooth: false } })}>
              角
            </button>
            <button type="button" tabIndex={0} aria-pressed={point.smooth} onClick={() => step({ edit: { at, smooth: true } })}>
              なめらか
            </button>
          </div>
        </section>
      )}
      <section>
        <h2>線の形</h2>
        <div className="segments" role="group" aria-label="線の形">
          <button type="button" tabIndex={0} aria-pressed={!target.shape.closed} onClick={() => step(closing(target, pen, false))}>
            開く
          </button>
          <button type="button" tabIndex={0} aria-pressed={target.shape.closed} disabled={!canClose(target.shape)} onClick={() => step(closing(target, pen, true))}>
            閉じる
          </button>
        </div>
      </section>
    </>
  );
}
