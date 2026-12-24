import type { Editing } from "../../sync/editing.ts";
import { type Chosen, resizable } from "../tools/selection.ts";
import { ColorField, Field } from "./Field.tsx";
import { common, type ElementChange, hexOf, readLength, readName, readPosition, withHex } from "./values.ts";

type DesignPanelProps = {
  chosen: Chosen[];
  edits: Editing;
  onChange: (changes: { [id: string]: ElementChange }) => Promise<void>;
};

export function DesignPanel({ chosen, edits, onChange }: DesignPanelProps) {
  return (
    <aside className="panel" aria-label="選択した要素の設定">
      <div className="tabs">
        <span>デザイン</span>
      </div>
      {chosen.length > 0 ? (
        <Settings key={chosen.map(({ id }) => id).join()} chosen={chosen} edits={edits} onChange={onChange} />
      ) : (
        <p>画面や要素を選ぶと、ここに設定が出ます。</p>
      )}
    </aside>
  );
}

function Settings({ chosen, edits, onChange }: DesignPanelProps) {
  const [first, ...others] = chosen;
  const only = others.length === 0 ? first : undefined;
  const sized = chosen.every(resizable);
  const save = (changeOf: (element: Chosen) => ElementChange) =>
    onChange(Object.fromEntries(chosen.map((element) => [element.id, changeOf(element)])));
  const field = (label: string, item: "x" | "y" | "width" | "height", read: (text: string) => number | undefined) => (
    <Field label={label} value={common(chosen.map((element) => element[item]))} edits={edits} read={read} onSave={(value) => save(() => ({ [item]: value }))} />
  );
  const position = (
    <div className="two">
      {field("X", "x", readPosition)}
      {field("Y", "y", readPosition)}
    </div>
  );
  const size = (
    <div className="two">
      {field("幅", "width", readLength)}
      {field("高さ", "height", readLength)}
    </div>
  );
  const color = common(chosen.map(({ fill }) => fill && hexOf(fill)));
  return (
    <div className="settings">
      {only && <Field label="名前" value={only.name} edits={edits} read={readName} onSave={(name) => save(() => ({ name }))} />}
      <section>
        <h2>{sized && !only?.screen ? "位置とサイズ" : "位置"}</h2>
        {position}
        {sized && !only?.screen && size}
      </section>
      {only?.screen && (
        <section>
          <h2>画面の大きさ</h2>
          {size}
          <p>
            変えても、中の要素の大きさは
            <wbr />
            変わりません。
          </p>
        </section>
      )}
      {chosen.every(({ frame, rectangle }) => frame || rectangle) && (
        <section>
          <h2>{only?.screen ? "背景" : "塗り"}</h2>
          <ColorField label="色" value={color} edits={edits} onSave={(hex) => save(({ fill }) => ({ fill: withHex(hex, fill) }))} />
        </section>
      )}
    </div>
  );
}
