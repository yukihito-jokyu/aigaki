import type { Editing } from "../../sync/editing.ts";
import { sized } from "../tools/pictures.ts";
import type { Chosen } from "../tools/selection.ts";
import { ColorField, Field } from "./Field.tsx";
import { changeAll, fillAll, nameOf, pictureOf, sectionsOf } from "./sections.ts";
import { common, type ElementChange, hexOf, readLength, readName, readPosition } from "./values.ts";

type DesignPanelProps = {
  chosen: Chosen[];
  edits: Editing;
  onChange: (changes: { [id: string]: ElementChange }) => Promise<void>;
  onReplace: (image: string) => void;
};

export function DesignPanel({ chosen, edits, onChange, onReplace }: DesignPanelProps) {
  return (
    <aside className="panel" aria-label="選択した要素の設定">
      <div className="tabs">
        <span>デザイン</span>
      </div>
      {chosen.length > 0 ? (
        <Settings key={chosen.map(({ id }) => id).join()} chosen={chosen} edits={edits} onChange={onChange} onReplace={onReplace} />
      ) : (
        <p>画面や要素を選ぶと、ここに設定が出ます。</p>
      )}
    </aside>
  );
}

const LABELS = { x: "X", y: "Y", width: "幅", height: "高さ" };

function Settings({ chosen, edits, onChange, onReplace }: DesignPanelProps) {
  const name = nameOf(chosen);
  const picture = pictureOf(chosen);
  return (
    <div className="settings">
      {name !== undefined && (
        <Field label="名前" value={name} edits={edits} read={readName} onSave={(name) => onChange(changeAll(chosen, () => ({ name })))} />
      )}
      {picture && (
        <section>
          <h2>画像</h2>
          <dl className="facts">
            <div>
              <dt>名前</dt>
              <dd>{picture.file}</dd>
            </div>
            <div>
              <dt>元の大きさ</dt>
              <dd>
                {picture.width} × {picture.height}
              </dd>
            </div>
          </dl>
          <button type="button" className="button quiet" onClick={() => onReplace(chosen[0]!.id)}>
            画像を差し替える
          </button>
        </section>
      )}
      {sectionsOf(chosen).map(({ title, lengths }) => (
        <section key={title}>
          <h2>{title}</h2>
          {lengths.length > 0 ? (
            <div className="two">
              {lengths.map((item) => (
                <Field
                  key={item}
                  label={LABELS[item]}
                  value={common(chosen.map((element) => element[item]))}
                  edits={edits}
                  read={item === "x" || item === "y" ? readPosition : readLength}
                  onSave={(value) => onChange(changeAll(chosen, (element) => (item === "width" || item === "height" ? sized(element, item, value) : { [item]: value })))}
                />
              ))}
            </div>
          ) : (
            <ColorField
              label="色"
              value={common(chosen.map(({ fill }) => fill && hexOf(fill)))}
              edits={edits}
              onSave={(hex) => onChange(fillAll(chosen, hex))}
            />
          )}
          {title === "画面の大きさ" && (
            <p>
              変えても、中の要素の大きさは
              <wbr />
              変わりません。
            </p>
          )}
        </section>
      ))}
      {picture && <p>画像はファイルの中に入ります。元の画像を動かしても消えません。</p>}
    </div>
  );
}
