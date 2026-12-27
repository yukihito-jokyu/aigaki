import type { Editing, Sent } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import { ColorField, Field } from "./Field.tsx";
import { addPaint, changeAll, fillAll, type Item, nameOf, removePaint, sectionsOf, strokeAll, valueOf, widenAll } from "./sections.ts";
import { TextFields } from "./TextFields.tsx";
import { common, type ElementChange, hexOf, readLength, readName, readOpacity, readPosition, readSides } from "./values.ts";

type DesignPanelProps = {
  chosen: Chosen[];
  edits: Editing;
  onChange: (changes: { [id: string]: ElementChange }) => Sent;
  onText: (id: string, text: string) => void;
};

export function DesignPanel({ chosen, edits, onChange, onText }: DesignPanelProps) {
  return (
    <aside className="panel" aria-label="選択した要素の設定">
      <div className="tabs">
        <span>デザイン</span>
      </div>
      {chosen.length > 0 ? (
        <Settings key={chosen.map(({ id }) => id).join()} chosen={chosen} edits={edits} onChange={onChange} onText={onText} />
      ) : (
        <p>画面や要素を選ぶと、ここに設定が出ます。</p>
      )}
    </aside>
  );
}

const FIELDS: { [item in Item]: { label: string; read: (text: string) => number | undefined; unit?: string } } = {
  x: { label: "X", read: readPosition },
  y: { label: "Y", read: readPosition },
  width: { label: "幅", read: readLength },
  height: { label: "高さ", read: readLength },
  cornerRadius: { label: "角丸", read: readLength },
  sides: { label: "角の数", read: readSides },
  opacity: { label: "不透明度", read: readOpacity, unit: "%" },
};

function Settings({ chosen, edits, onChange, onText }: DesignPanelProps) {
  const name = nameOf(chosen);
  return (
    <div className="settings">
      {name !== undefined && (
        <Field label="名前" value={name} edits={edits} read={readName} onSave={(name) => onChange(changeAll(chosen, () => ({ name })))} />
      )}
      {chosen.every(({ letters }) => letters) && <TextFields chosen={chosen} edits={edits} onChange={onChange} onText={onText} />}
      {sectionsOf(chosen).map(({ title, items, paint, open, removable }) => (
        <section key={title}>
          <div className="section-head">
            <h2 className={paint && !open ? "closed" : undefined}>{title}</h2>
            {paint && removable && (
              <button
                type="button"
                className="icon"
                aria-label={open ? `${title}を外す` : `${title}を付ける`}
                onClick={() => onChange((open ? removePaint : addPaint)(chosen, paint)).catch(() => {})}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={open ? "M5 12h14" : "M12 5v14M5 12h14"} />
                </svg>
              </button>
            )}
          </div>
          {items.length > 0 && (
            <div className="two">
              {items.map((item) => (
                <Field
                  key={item}
                  {...FIELDS[item]}
                  value={common(chosen.map((element) => valueOf(element, item)))}
                  edits={edits}
                  onSave={(value) => onChange(changeAll(chosen, () => ({ [item]: value })))}
                />
              ))}
            </div>
          )}
          {paint === "fill" && open && (
            <ColorField
              label="色"
              value={common(chosen.map(({ fill }) => fill && hexOf(fill)))}
              edits={edits}
              onSave={(hex) => onChange(fillAll(chosen, hex))}
            />
          )}
          {paint === "stroke" && open && (
            <div className="two stroke">
              <ColorField
                label="色"
                value={common(chosen.map(({ stroke }) => stroke && hexOf(stroke.color)))}
                edits={edits}
                onSave={(hex) => onChange(strokeAll(chosen, hex))}
              />
              <Field
                label="太さ"
                value={common(chosen.map(({ stroke }) => stroke?.width))}
                edits={edits}
                read={readLength}
                onSave={(width) => onChange(widenAll(chosen, width))}
              />
            </div>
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
