import { useEffect, useState } from "react";
import { installedFonts } from "../../render/load.ts";
import type { Align } from "../../render/paragraph.ts";
import type { Editing } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import type { Changes } from "../tools/texts.ts";
import { Choice, Field, LongField } from "./Field.tsx";
import { type Face, faceOf, familiesOf, nearest, stylesOf } from "./faces.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, MIXED, readSize } from "./values.ts";

const ALIGNS: { align: Align; name: string }[] = [
  { align: "", name: "左" },
  { align: "center", name: "中央" },
  { align: "right", name: "右" },
];

const WIDTHS = [
  { value: "auto", name: "自動" },
  { value: "fixed", name: "固定" },
];

function useFaces(): Face[] | undefined {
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

type TextFieldsProps = { chosen: Chosen[]; edits: Editing; onChange: (changes: Changes) => Promise<void>; onText: (id: string, text: string) => void };

export function TextFields({ chosen, edits, onChange, onText }: TextFieldsProps) {
  const found = useFaces();
  const faces = found ?? [];
  const letters = chosen.map(({ letters }) => letters!);
  const save = (change: ElementChange) => onChange(changeAll(chosen, () => change));
  const choose = (change: ElementChange) => {
    save(change).catch(() => {});
  };
  const font = common(letters.map(({ font }) => font));
  const families = letters.map(({ font }) => faceOf(faces, font)?.family ?? font);
  const family = common(families);
  const styles = family === MIXED ? [] : stylesOf(faces, family);
  const align = common(letters.map(({ align }) => align));

  return (
    <>
      {letters.length === 1 && (
        <section>
          <h2>文字</h2>
          <LongField label="文字の内容" value={letters[0]!.text} edits={edits} onSave={(text) => onText(chosen[0]!.id, text)} />
        </section>
      )}
      <section>
        <h2>書体</h2>
        <Choice
          label="書体"
          value={family}
          loading={found ? undefined : "ほかの書体を読み込んでいます…"}
          options={[...new Set([...familiesOf(faces), ...families])].map((family) => ({ value: family, name: family }))}
          onChoose={(family) => {
            choose({ font: nearest(faces, family, font === MIXED ? undefined : faceOf(faces, font))?.name ?? family });
          }}
        />
        <div className="two">
          <Choice label="太さ" value={font} options={styles.map(({ name, style }) => ({ value: name, name: style }))} onChoose={(font) => choose({ font })} />
          <Field label="大きさ" value={common(letters.map(({ fontSize }) => fontSize))} edits={edits} read={readSize} onSave={(fontSize) => save({ fontSize })} />
          <Field label="行間" value={common(letters.map(({ lineHeight }) => lineHeight))} edits={edits} read={readSize} onSave={(lineHeight) => save({ lineHeight })} />
          <Choice
            label="幅"
            value={common(letters.map(({ autoWidth }) => (autoWidth ? "auto" : "fixed")))}
            options={WIDTHS}
            onChoose={(width) => choose({ autoWidth: width === "auto" })}
          />
        </div>
        <div className="text-aligns" role="group" aria-label="揃え">
          {ALIGNS.map((item) => (
            <button key={item.align} type="button" aria-pressed={item.align === align} onClick={() => choose({ align: item.align })}>
              {item.name}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
