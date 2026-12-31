import type { Color } from "../../render/document.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import { type Places, placesLabel } from "./components.ts";
import { ColorField, Field } from "./Field.tsx";
import { hexOf, readLength, readName, withHex } from "./values.ts";
import type { Listed } from "./variables.ts";

export type VariableFieldsProps = {
  variable: Listed<Color | number>;
  places: Places;
  edits: Editing;
  onChange: (change: { name?: string; color?: Color; number?: number }) => Sent;
  onSee: (page: string, ids: string[]) => void;
  onDelete: () => void;
};

export function VariableFields({ variable: { name, value }, places, edits, onChange, onSee, onDelete }: VariableFieldsProps) {
  return (
    <div className="settings">
      <section>
        <h2>変数</h2>
        <Field label="名前" value={name} edits={edits} read={readName} onSave={(name) => onChange({ name })} />
        {typeof value === "number" ? (
          <Field label="数値" value={value} edits={edits} read={readLength} onSave={(number) => onChange({ number })} />
        ) : (
          <ColorField label="色" value={hexOf(value)} edits={edits} onSave={(hex) => onChange({ color: withHex(hex, value) })} />
        )}
      </section>
      <section className="uses">
        <div className="section-head">
          <h2>使っている場所</h2>
          <span>{placesLabel(places.reduce((total, { ids }) => total + ids.length, 0))}</span>
        </div>
        {places.map(({ page, ids }) => (
          <button key={page.id} type="button" className="row" onClick={() => onSee(page.id, ids)}>
            <span className="name">{page.name}</span>
            <span className="places">{placesLabel(ids.length)}</span>
          </button>
        ))}
        {places.length > 0 && <p>押すと、使っている要素を選びます。</p>}
      </section>
      <section>
        <button type="button" className="button quiet" onClick={onDelete}>
          変数を削除
        </button>
      </section>
    </div>
  );
}
