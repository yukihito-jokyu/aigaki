import type { Editing } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import type { Arrangement } from "../tools/alignment.ts";
import { Arrange } from "./Arrange.tsx";
import { ColorField, Field } from "./Field.tsx";
import { changeAll, fillAll, nameOf, sectionsOf } from "./sections.ts";
import { common, type ElementChange, hexOf, readLength, readName, readPosition } from "./values.ts";

type DesignPanelProps = {
  chosen: Chosen[];
  movable: number;
  edits: Editing;
  onChange: (changes: { [id: string]: ElementChange }) => Promise<void>;
  onArrange: (arrangement: Arrangement) => void;
};

export function DesignPanel(props: DesignPanelProps) {
  const { chosen } = props;
  return (
    <aside className="panel" aria-label="選択した要素の設定">
      <div className="tabs">
        <span>デザイン</span>
      </div>
      {chosen.length > 0 ? (
        <Settings key={chosen.map(({ id }) => id).join()} {...props} />
      ) : (
        <p>画面や要素を選ぶと、ここに設定が出ます。</p>
      )}
    </aside>
  );
}

const LABELS = { x: "X", y: "Y", width: "幅", height: "高さ" };

function Settings({ chosen, movable, edits, onChange, onArrange }: DesignPanelProps) {
  const name = nameOf(chosen);
  return (
    <div className="settings">
      {name !== undefined && (
        <Field label="名前" value={name} edits={edits} read={readName} onSave={(name) => onChange(changeAll(chosen, () => ({ name })))} />
      )}
      {movable > 1 && <Arrange movable={movable} onArrange={onArrange} />}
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
                  onSave={(value) => onChange(changeAll(chosen, () => ({ [item]: value })))}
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
    </div>
  );
}
