import { useEffect, useState } from "react";
import { installedFonts } from "../../render/installed.ts";
import type { Align } from "../../render/paragraph.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import type { Changes } from "../tools/texts.ts";
import { Choice, Field, LongField } from "./Field.tsx";
import { type Face, faceOf, familyOptions, weightOptions } from "./faces.ts";
import { changeAll, familyAll } from "./sections.ts";
import { sizingsOf, textWidthOf, widenText } from "./sizing.ts";
import { common, type ElementChange, readName, readSize } from "./values.ts";
import type { BindNumber } from "./variables.ts";

const ALIGNS: { align: Align; name: string }[] = [
  { align: "", name: "左" },
  { align: "center", name: "中央" },
  { align: "right", name: "右" },
];

const WIDTHS = [
  { value: "auto", name: "自動" },
  { value: "fixed", name: "固定" },
];
const FILL = { value: "fill", name: "親に合わせる" };

export function useFaces(): Face[] | undefined {
  const [faces, setFaces] = useState<Face[]>();
  useEffect(() => {
    let closed = false;
    installedFonts().then((found) => !closed && setFaces(found), () => !closed && setFaces([]));
    return () => {
      closed = true;
    };
  }, []);
  return faces;
}

type TextFieldsProps = { chosen: Chosen[]; edits: Editing; bind: BindNumber; onChange: (changes: Changes) => Sent; onText: (id: string, text: string) => void };

export function TextFields({ chosen, edits, bind, onChange, onText }: TextFieldsProps) {
  const found = useFaces();
  const faces = found ?? [];
  const letters = chosen.map(({ letters }) => letters!);
  const save = (change: ElementChange) => onChange(changeAll(chosen, () => change));
  const choose = (change: ElementChange) => {
    save(change).catch(() => {});
  };
  const font = common(letters.map(({ font }) => font));
  const families = letters.map(({ font }) => faceOf(faces, font)?.family ?? font);
  const weights = weightOptions(faces, families);
  const align = common(letters.map(({ align }) => align));

  return (
    <>
      {letters.length === 1 && (
        <section>
          <h2>文字</h2>
          <LongField
            label="文字の内容"
            value={letters[0]!.text}
            edits={edits}
            onSave={(text) => {
              if (readName(text)) onText(chosen[0]!.id, text);
              return undefined;
            }}
          />
        </section>
      )}
      <section>
        <h2>書体</h2>
        <Choice
          label="書体"
          value={common(families)}
          loading={found ? undefined : "ほかの書体を読み込んでいます…"}
          search
          options={familyOptions(found, families)}
          onChoose={(family) => {
            onChange(familyAll(chosen, faces, family)).catch(() => {});
          }}
        />
        <div className="two">
          {weights && <Choice label="太さ" value={font} options={weights} onChoose={(font) => choose({ font })} />}
          <Field label="大きさ" value={common(letters.map(({ fontSize }) => fontSize))} edits={edits} binding={bind("fontSize")} read={readSize} onSave={(fontSize) => save({ fontSize: { direct: fontSize } })} />
          <Field label="行間" value={common(letters.map(({ lineHeight }) => lineHeight))} edits={edits} read={readSize} onSave={(lineHeight) => save({ lineHeight })} />
          <Choice
            label="幅"
            value={common(chosen.map(textWidthOf))}
            options={sizingsOf(chosen, "width").length > 1 ? [...WIDTHS, FILL] : WIDTHS}
            onChoose={(width) => onChange(widenText(chosen, width)).catch(() => {})}
          />
        </div>
        <div className="text-aligns" role="group" aria-label="揃え">
          {ALIGNS.map((item) => (
            <button key={item.align} type="button" tabIndex={0} aria-pressed={item.align === align} onClick={() => choose({ align: item.align })}>
              {item.name}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
