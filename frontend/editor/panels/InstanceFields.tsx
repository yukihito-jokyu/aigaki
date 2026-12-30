import type { Editing, Sent } from "../../sync/editing.ts";
import type { Component, InstanceText } from "./components.ts";
import { LongField } from "./Field.tsx";

export function OriginalNote({ name, places }: Pick<Component, "name" | "places">) {
  return (
    <section>
      <h2>{name}の原本</h2>
      <p>{places === 0 ? "まだ、どこにも置いていません。" : `変えると、使っている${places}か所に反映されます。`}</p>
    </section>
  );
}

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
