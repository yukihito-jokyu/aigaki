import { useState } from "react";
import type { Spacing } from "../../render/scene.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import { Choice, Field } from "./Field.tsx";
import { layOut } from "./sections.ts";
import { common, type ElementChange, readLength } from "./values.ts";

const DIRECTIONS = [
  { direction: "vertical", name: "縦" },
  { direction: "horizontal", name: "横" },
];

const WRAPS = [
  { value: "no", name: "しない" },
  { value: "yes", name: "する" },
];

const PADDINGS = [
  { side: "top", pad: "padTop", label: "上" },
  { side: "bottom", pad: "padBottom", label: "下" },
  { side: "left", pad: "padLeft", label: "左" },
  { side: "right", pad: "padRight", label: "右" },
] as const;

type LayoutFieldsProps = { chosen: Chosen[]; edits: Editing; onChange: (changes: { [id: string]: ElementChange }) => Sent };

export function LayoutFields({ chosen, edits, onChange }: LayoutFieldsProps) {
  const spacings = chosen.flatMap(({ spacing }) => spacing ?? []);
  const direction = common(spacings.map(({ direction }) => direction));
  const lengthOf = (item: Exclude<keyof Spacing, "direction" | "wrap">) => common(spacings.map((spacing) => spacing[item]));
  const save = (change: Parameters<typeof layOut>[1]) => onChange(layOut(chosen, change));
  const padding = common(spacings.flatMap(({ top, right, bottom, left }) => [top, right, bottom, left]));
  const [apart, setApart] = useState(typeof padding !== "number");
  return (
    <>
      <div className="text-aligns" role="group" aria-label="並べる向き">
        {DIRECTIONS.map((item) => (
          <button key={item.direction} type="button" tabIndex={0} aria-pressed={item.direction === direction} onClick={() => save({ direction: item.direction }).catch(() => {})}>
            {item.name}
          </button>
        ))}
      </div>
      <div className="two">
        <Field label="間隔" value={lengthOf("gap")} edits={edits} read={readLength} onSave={(gap) => save({ gap })} />
        <Field label="余白" value={padding} edits={edits} read={readLength} onSave={(all) => save({ padTop: all, padRight: all, padBottom: all, padLeft: all })} />
        {apart &&
          PADDINGS.map(({ side, pad, label }) => (
            <Field key={side} label={label} value={lengthOf(side)} edits={edits} read={readLength} onSave={(length) => save({ [pad]: length })} />
          ))}
      </div>
      <button type="button" className="button quiet" aria-expanded={apart} onClick={() => setApart(!apart)}>
        {apart ? "余白をまとめる" : "上下左右の余白を分ける"}
      </button>
      <Choice
        label="折り返し"
        value={common(spacings.map(({ wrap }) => (wrap ? "yes" : "no")))}
        options={WRAPS}
        onChoose={(wrap) => save({ wrap: wrap === "yes" }).catch(() => {})}
      />
    </>
  );
}
