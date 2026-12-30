import { useState } from "react";
import type { Spacing } from "../../render/scene.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import { Choice, Field } from "./Field.tsx";
import { flowTo, layoutItemsOf, layOut } from "./sections.ts";
import { common, type ElementChange, readColumns, readLength } from "./values.ts";
import type { BindNumber } from "./variables.ts";

const DIRECTIONS = [
  { direction: "vertical", name: "縦" },
  { direction: "horizontal", name: "横" },
  { direction: "grid", name: "グリッド" },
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

type LayoutFieldsProps = { chosen: Chosen[]; edits: Editing; bind: BindNumber; onChange: (changes: { [id: string]: ElementChange }) => Sent };

export function LayoutFields({ chosen, edits, bind, onChange }: LayoutFieldsProps) {
  const spacings = chosen.flatMap(({ spacing }) => spacing ?? []);
  const direction = common(spacings.map(({ direction }) => direction));
  const items = layoutItemsOf(chosen);
  const lengthOf = (item: Exclude<keyof Spacing, "direction" | "wrap">) => common(spacings.map((spacing) => spacing[item]));
  const save = (change: Parameters<typeof layOut>[1]) => onChange(layOut(chosen, change));
  const padding = common(spacings.flatMap(({ top, right, bottom, left }) => [top, right, bottom, left]));
  const [apart, setApart] = useState(typeof padding !== "number");
  return (
    <>
      <div className="text-aligns" role="group" aria-label="並べる向き">
        {DIRECTIONS.map((item) => (
          <button key={item.direction} type="button" tabIndex={0} aria-pressed={item.direction === direction} onClick={() => onChange(flowTo(chosen, item.direction)).catch(() => {})}>
            {item.name}
          </button>
        ))}
      </div>
      <div className="two">
        {items.includes("columns") && <Field label="列数" value={lengthOf("columns")} edits={edits} read={readColumns} onSave={(columns) => save({ columns })} />}
        {items.includes("gap") && <Field label="間隔" value={lengthOf("gap")} edits={edits} binding={bind("gap")} read={readLength} onSave={(gap) => save({ gap: { direct: gap } })} />}
        <Field label="余白" value={padding} edits={edits} binding={bind("padTop", "padRight", "padBottom", "padLeft")} read={readLength} onSave={(all) => save({ padTop: { direct: all }, padRight: { direct: all }, padBottom: { direct: all }, padLeft: { direct: all } })} />
        {items.includes("columnGap") && <Field label="列間" value={lengthOf("gap")} edits={edits} binding={bind("gap")} read={readLength} onSave={(gap) => save({ gap: { direct: gap } })} />}
        {items.includes("rowGap") && <Field label="行間" value={lengthOf("rowGap")} edits={edits} binding={bind("rowGap")} read={readLength} onSave={(rowGap) => save({ rowGap: { direct: rowGap } })} />}
        {apart &&
          PADDINGS.map(({ side, pad, label }) => (
            <Field key={side} label={label} value={lengthOf(side)} edits={edits} binding={bind(pad)} read={readLength} onSave={(length) => save({ [pad]: { direct: length } })} />
          ))}
      </div>
      <button type="button" className="button quiet" aria-expanded={apart} onClick={() => setApart(!apart)}>
        {apart ? "余白をまとめる" : "上下左右の余白を分ける"}
      </button>
      {items.includes("wrap") && (
        <Choice
          label="折り返し"
          value={common(spacings.map(({ wrap }) => (wrap ? "yes" : "no")))}
          options={WRAPS}
          onChoose={(wrap) => save({ wrap: wrap === "yes" }).catch(() => {})}
        />
      )}
    </>
  );
}
