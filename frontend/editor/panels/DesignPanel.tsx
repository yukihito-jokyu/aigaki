import { type ReactNode, type Ref, useImperativeHandle, useState } from "react";
import type { Color } from "../../render/document.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import type { Pen, Step, Target } from "../tools/pen.ts";
import { asDrawn, type Chosen } from "../tools/selection.ts";
import type { Arrangement } from "../tools/alignment.ts";
import { Arrange } from "./Arrange.tsx";
import { type Combine, CombineFields } from "./Combine.tsx";
import { type ChoiceProps, ColorField, Field, SizeField } from "./Field.tsx";
import type { Original as Edited } from "./components.ts";
import { type Axes, AxisFields, DetachField, InstanceTexts, type OwnTexts, type Original, OriginalField, OriginalNote, VariantField } from "./InstanceFields.tsx";
import { LayoutFields } from "./LayoutFields.tsx";
import { ModeFields, type PageModes } from "./ModeFields.tsx";
import { addPart, changeAll, combinableOf, fillAll, type Item, lengthAll, nameOf, paintsOf, pictureOf, removePart, sectionsOf, strokeAll, valueOf, widenAll } from "./sections.ts";
import { PathFields } from "./PathFields.tsx";
import { resizeAll, sizeBy, sizingOf, sizingsOf } from "./sizing.ts";
import { TextFields } from "./TextFields.tsx";
import { common, type ElementChange, hexOf, readLength, readName, readOpacity, readPosition, readSides, withHex } from "./values.ts";
import { appliedTo, type Bindable, bindingOf, type BindNumber, type ChangeLatest, nameable, numberBindingOf, type Variables } from "./variables.ts";

type DesignPanelProps = {
  chosen: Chosen[];
  units: number;
  edits: Editing;
  variables: Variables;
  onChange: (changes: { [id: string]: ElementChange }) => Sent;
  onLatest: ChangeLatest;
  onName: (item: Bindable, color: Color) => void;
  onPosition: (changes: { [id: string]: ElementChange }) => Sent;
  onArrange: (arrangement: Arrangement) => void;
  combine: Combine;
  onReplace: (image: string) => void;
  onText: (id: string, text: string) => Sent | undefined;
  path?: { target: Target; pen: Pen };
  onStep: (step: Step) => Sent | undefined;
  onDone: () => void;
  edited?: Edited;
  axes?: Axes;
  original?: Original;
  variants?: ChoiceProps;
  ownTexts?: OwnTexts;
  onDetach?: () => void;
  variable?: ReactNode;
  prototype?: ReactNode;
  onPrototype: (shown: boolean) => void;
  modes?: PageModes;
};

export function DesignPanel({ ref, ...props }: DesignPanelProps & { ref: Ref<(drawn: Chosen[]) => void> }) {
  const { chosen, edits, edited, original, variants, ownTexts, onDetach, variable, prototype, onPrototype, modes, onChange } = props;
  const [drawn, setDrawn] = useState<Chosen[]>([]);
  useImperativeHandle(ref, () => setDrawn, []);
  return (
    <aside className="panel" aria-label="選択した要素の設定">
      {!variable && (
        <div className="segments" role="group" aria-label="設定の種類">
          <button type="button" tabIndex={0} aria-pressed={!prototype} onClick={() => onPrototype(false)}>
            デザイン
          </button>
          <button type="button" tabIndex={0} aria-pressed={!!prototype} onClick={() => onPrototype(true)}>
            プロトタイプ
          </button>
        </div>
      )}
      {prototype ? (
        prototype
      ) : chosen.length > 0 ? (
        <Settings key={chosen.map(({ id }) => id).join()} {...props} drawn={asDrawn(chosen, drawn)} />
      ) : onDetach ? (
        <div className="settings">
          {original && <OriginalField {...original} />}
          {variants && <VariantField {...variants} />}
          {ownTexts && <InstanceTexts key={ownTexts.id} {...ownTexts} edits={edits} />}
          <DetachField onDetach={onDetach} />
        </div>
      ) : edited ? (
        <div className="settings">
          <OriginalNote {...edited} />
        </div>
      ) : (
        (variable ?? (
          <>
            <p>画面や要素を選ぶと、ここに設定が出ます。</p>
            {modes && (
              <div className="settings">
                <section>
                  <h2>ライトとダーク</h2>
                  <ModeFields {...modes} chosen={chosen} onChange={onChange} />
                </section>
              </div>
            )}
          </>
        ))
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

function Settings({ chosen, drawn, units, edits, variables, onChange, onLatest, onName, onPosition, onArrange, combine, onReplace, onText, path, onStep, onDone, edited, axes, original, variants, ownTexts, onDetach, modes }: DesignPanelProps & { drawn: Chosen[] }) {
  const name = path ? undefined : nameOf(chosen);
  const picture = pictureOf(chosen);
  const combinable = path ? undefined : combinableOf(chosen);
  const bindNumber: BindNumber = (...items) => numberBindingOf(chosen, items, variables.numbers, { onChange, onLatest });
  const colorField = (item: "fill" | "strokeColor", onSave: (hex: string) => Sent) => {
    const like = nameable(chosen, item);
    return (
      <ColorField
        label="色"
        value={common(chosen.map((element) => appliedTo(element)[item]).map((color) => color && hexOf(color)))}
        edits={edits}
        binding={{ variables: variables.colors, ...bindingOf(chosen, [item], { onChange, onLatest }) }}
        onSave={onSave}
        onName={like && ((hex) => onName(item, withHex(hex, like)))}
      />
    );
  };
  return (
    <div className="settings">
      {edited && <OriginalNote {...edited} />}
      {axes && <AxisFields {...axes} edits={edits} />}
      {name !== undefined && (
        <Field label="名前" value={name} edits={edits} read={readName} onSave={(name) => onChange(changeAll(chosen, () => ({ name })))} />
      )}
      {original && <OriginalField {...original} />}
      {variants && <VariantField {...variants} />}
      {ownTexts && <InstanceTexts {...ownTexts} edits={edits} />}
      {units > 1 && <Arrange units={units} onArrange={onArrange} />}
      {chosen.every(({ letters }) => letters) && <TextFields chosen={chosen} edits={edits} bind={bindNumber} onChange={onChange} onText={onText} />}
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
      {path && <PathFields {...path} edits={edits} onStep={onStep} />}
      {(path ? paintsOf(chosen) : sectionsOf(drawn)).map(({ title, items, part, open, removable }) => (
        <section key={items.includes("x") ? "x" : title}>
          <div className="section-head">
            <h2 className={part && !open ? "closed" : undefined}>{title}</h2>
            {part && removable && (
              <button
                type="button"
                className="icon"
                aria-label={open ? `${title}を外す` : `${title}を付ける`}
                onClick={() => onChange((open ? removePart : addPart)(chosen, part)).catch(() => {})}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={open ? "M5 12h14" : "M12 5v14M5 12h14"} />
                </svg>
              </button>
            )}
          </div>
          {items.length > 0 && (
            <div className="two">
              {items.map((item) => {
                const value = common(drawn.map((element) => valueOf(element, item)));
                const field = { ...FIELDS[item], edits };
                if (item !== "width" && item !== "height") return <Field key={item} {...field} binding={item === "cornerRadius" ? bindNumber(item) : undefined} value={value} onSave={(value) => (item === "x" || item === "y" ? onPosition : onChange)(lengthAll(chosen, item, value))} />;
                const save = (length: number) => onChange(resizeAll(chosen, item, length));
                const options = sizingsOf(drawn, item);
                if (options.length === 1) return <Field key={item} {...field} value={value} onSave={save} />;
                return (
                  <SizeField
                    key={item}
                    {...field}
                    value={value}
                    sizing={sizingOf(drawn, item)}
                    options={options}
                    onSave={save}
                    onSizing={(sizing) => onChange(sizeBy(chosen, item, sizing)).catch(() => {})}
                  />
                );
              })}
            </div>
          )}
          {part === "fill" && open && colorField("fill", (hex) => onChange(fillAll(chosen, hex)))}
          {part === "stroke" && open && (
            <div className="two stroke">
              {colorField("strokeColor", (hex) => onChange(strokeAll(chosen, hex)))}
              <Field
                label="太さ"
                value={common(chosen.map(({ stroke }) => stroke?.width))}
                edits={edits}
                read={readLength}
                onSave={(width) => onChange(widenAll(chosen, width))}
              />
            </div>
          )}
          {part === "layout" && open && <LayoutFields chosen={chosen} edits={edits} bind={bindNumber} onChange={onChange} />}
          {title === "ライトとダーク" && modes && <ModeFields {...modes} chosen={chosen} onChange={onChange} />}
          {title === "画面の大きさ" && !chosen[0]!.spacing && (
            <p>
              変えても、中の要素の大きさは
              <wbr />
              変わりません。
            </p>
          )}
        </section>
      ))}
      {onDetach && <DetachField onDetach={onDetach} />}
      {combinable && <CombineFields {...combinable} {...combine} />}
      {path && (
        <button type="button" className="button" onClick={onDone}>
          編集を終える
        </button>
      )}
      {picture && <p>画像はファイルの中に入ります。元の画像を動かしても消えません。</p>}
    </div>
  );
}
