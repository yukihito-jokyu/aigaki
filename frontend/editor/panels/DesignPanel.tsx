import type { Color, Element } from "../../render/document.ts";
import type { Editing } from "../../sync/editing.ts";
import { ColorField, Field } from "./Field.tsx";
import { readLength, readName } from "./values.ts";

export type FrameChange = { name?: string; width?: number; height?: number; fill?: Color };

type DesignPanelProps = {
  frame?: Element & { id: string };
  fill?: Color;
  edits: Editing;
  onChange: (change: FrameChange) => Promise<void>;
};

export function DesignPanel({ frame, fill, edits, onChange }: DesignPanelProps) {
  return (
    <aside className="panel" aria-label="選択した要素の設定">
      <div className="tabs">
        <span>デザイン</span>
      </div>
      {frame ? (
        <div className="settings" key={frame.id}>
          <Field label="名前" value={frame.name} edits={edits} read={readName} onSave={(name) => onChange({ name })} />
          <section>
            <h2>画面の大きさ</h2>
            <div className="two">
              <Field label="幅" value={frame.width} edits={edits} read={readLength} onSave={(width) => onChange({ width })} />
              <Field label="高さ" value={frame.height} edits={edits} read={readLength} onSave={(height) => onChange({ height })} />
            </div>
            <p>
              変えても、中の要素の大きさは
              <wbr />
              変わりません。
            </p>
          </section>
          <section>
            <h2>背景</h2>
            <ColorField label="色" value={fill} edits={edits} onSave={(fill) => onChange({ fill })} />
          </section>
        </div>
      ) : (
        <p>画面や要素を選ぶと、ここに設定が出ます。</p>
      )}
    </aside>
  );
}
