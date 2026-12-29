import type { Editing, Sent } from "../../sync/editing.ts";
import type { InstanceText } from "./components.ts";
import { LongField } from "./Field.tsx";

export type Original = { name: string; onEdit: () => void };

export function OriginalField({ name, onEdit }: Original) {
  return (
    <section>
      <div className="section-head">
        <h2>{name}</h2>
        <button type="button" className="button quiet" onClick={onEdit}>
          原本を編集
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
