import { PlusIcon } from "../../files/icons.tsx";
import type { Editing, Sent } from "../../sync/editing.ts";
import { shownOf } from "./choosing.ts";
import type { InstanceText, Original as Edited } from "./components.ts";
import { Choice, type ChoiceProps, Field, LongField } from "./Field.tsx";
import { readName } from "./values.ts";

export function OriginalNote({ name, places }: Edited) {
  return (
    <section>
      <h2>{name}の原本</h2>
      <p>{places === 0 ? "まだ、どこにも置いていません。" : `変えると、使っている${places}か所に反映されます。`}</p>
    </section>
  );
}

export type Axes = {
  axes: { name: string; option: string }[];
  onAxis: () => void;
  onAxisName: (at: number, name: string) => Sent;
  onOption: (at: number, option: string) => Sent;
  onAdd: (at: number) => void;
};

export function AxisFields({ axes, edits, onAxis, onAxisName, onOption, onAdd }: Axes & { edits: Editing }) {
  return (
    <section>
      <div className="section-head">
        <h2>選べる項目</h2>
        <button type="button" className="icon" aria-label="項目を足す" onClick={onAxis}>
          <PlusIcon size={16} />
        </button>
      </div>
      {axes.map(({ name, option }, at) => (
        <div key={`${axes.length}-${at}`} className="axis">
          <Field label="項目" value={name} edits={edits} read={(name) => name} onSave={(name) => onAxisName(at, name)} />
          <Field label="選択肢" value={option} edits={edits} read={readName} onSave={(option) => onOption(at, option)} />
          <button type="button" className="icon" aria-label={`${name}の選択肢を足す`} onClick={() => onAdd(at)}>
            <PlusIcon size={16} />
          </button>
        </div>
      ))}
    </section>
  );
}

export const VariantField = (choice: ChoiceProps) => (
  <section className="variant">
    <Choice {...choice} title={`${choice.label}\n${shownOf(choice.options, choice.value)}`} />
  </section>
);

export type Original = { name: string; onShow: () => void };

export function OriginalField({ name, onShow }: Original) {
  return (
    <section>
      <div className="section-head">
        <h2>{name}</h2>
        <button type="button" className="button quiet" onClick={onShow}>
          原本を見る
        </button>
      </div>
    </section>
  );
}

export type OwnTexts = { id: string; texts: InstanceText[]; onText: (role: string, text: string) => Sent };

export function InstanceTexts({ texts, edits, onText }: OwnTexts & { edits: Editing }) {
  const fields = texts.filter(({ own, hidden }) => own || !hidden);
  return fields.map(({ id, role, name, text, own }) => (
    <section key={id}>
      <h2>{fields.length === 1 ? "文字" : name}</h2>
      <LongField label={fields.length === 1 ? "文字の内容" : `${name}の内容`} value={text} edits={edits} onSave={(text) => onText(role, text)} />
      <p style={{ visibility: own ? undefined : "hidden" }}>空にすると、原本の文字に戻ります。</p>
    </section>
  ));
}

export function DetachField({ onDetach }: { onDetach: () => void }) {
  return (
    <section>
      <button type="button" className="button quiet" onMouseDown={(event) => event.preventDefault()} onClick={onDetach}>
        連動を解除
      </button>
      <p>解除すると、原本を変えても変わりません。</p>
    </section>
  );
}
