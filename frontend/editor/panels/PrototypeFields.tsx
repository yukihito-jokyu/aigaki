import type { Editing, Sent } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import type { Option } from "./choosing.ts";
import { Choice, type ChoiceProps, Field } from "./Field.tsx";
import { ACTIONS, type Action, actAll, actionOf, goAll, showAll, stopAll } from "./prototype.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, type Mixed, readSeconds, spokenOf } from "./values.ts";
import type { ChangeLatest } from "./variables.ts";

const EFFECTS = [
  { value: "instant", name: "即時" },
  { value: "fade", name: "フェード" },
  { value: "slide", name: "スライド" },
];

const SCROLLS = [
  { value: "", name: "しない" },
  { value: "vertical", name: "縦" },
  { value: "horizontal", name: "横" },
];

type PrototypeFieldsProps = {
  chosen: Chosen[];
  screens: Option[];
  hover?: ChoiceProps;
  edits: Editing;
  onChange: (changes: { [id: string]: ElementChange }) => Sent;
  onLatest: ChangeLatest;
};

export function PrototypeFields({ chosen, screens, hover, edits, onChange, onLatest }: PrototypeFieldsProps) {
  if (chosen.length === 0 && !hover) return <p>画面や要素を選ぶと、ここに設定が出ます。</p>;
  return (
    <div className="settings">
      {chosen.length > 0 && <ClickFields {...{ chosen, screens, edits, onLatest }} />}
      {hover && (
        <section>
          <h2>ポインターを重ねたとき</h2>
          <Choice {...hover} />
        </section>
      )}
      {chosen.length > 0 && chosen.every(({ frame }) => frame) && (
        <section>
          <h2>スクロール</h2>
          <Segments label="スクロール" value={common(chosen.map(({ frame }) => frame!.scroll ?? ""))} options={SCROLLS} onChoose={(scroll) => onChange(changeAll(chosen, () => ({ scroll }))).catch(() => {})} />
          <p>中身がはみ出した分を、スクロールで見られます。</p>
        </section>
      )}
    </div>
  );
}

function ClickFields({ chosen, screens, edits, onLatest }: Pick<PrototypeFieldsProps, "chosen" | "screens" | "edits" | "onLatest">) {
  const clicks = chosen.flatMap(({ click }) => click ?? []);
  const open = clicks.length > 0;
  const every = clicks.length === chosen.length;
  const action = common(chosen.map(({ click }) => click && actionOf(click)));
  const effect = common(clicks.map(({ effect }) => effect));
  const [first] = screens;
  const send = (changesOf: Parameters<ChangeLatest>[0]) => void onLatest(changesOf).catch(() => {});
  return (
    <>
      <section>
        <div className="section-head">
          <h2 className={open ? undefined : "closed"}>押したとき</h2>
          <button
            type="button"
            className="icon"
            aria-label={open ? "押したときの動作を外す" : "押したときの動作を付ける"}
            disabled={!open && !first}
            onClick={() => send((now) => (open ? stopAll(now) : actAll(now, "move", first!.value)))}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={open ? "M5 12h14" : "M12 5v14M5 12h14"} />
            </svg>
          </button>
        </div>
        {!open && !first && <p>移動先になる画面がありません。画面をもう1つ作ると、付けられます。</p>}
        {open && (
          <>
            <Choice
              label="動作"
              value={action ?? ""}
              options={ACTIONS.map((option) => ({ ...option, disabled: option.value !== "close" && !first }))}
              onChoose={(action) => send((now) => actAll(now, action as Action, first?.value))}
            />
            {every && clicks.every(({ frame }) => frame) && (
              <Choice label={action === "overlay" ? "重ねる画面" : "移動先"} value={common(clicks.map(({ frame }) => frame!))} options={screens} onChoose={(frame) => send((now) => goAll(now, frame))} />
            )}
            {action === "overlay" && <p>開いている間、後ろの画面は動きません。</p>}
          </>
        )}
      </section>
      {every && (
        <section>
          <h2>動きの見せ方</h2>
          <Segments label="動きの見せ方" value={effect} options={EFFECTS} onChoose={(effect) => send((now) => showAll(now, { effect }))} />
          {effect !== "instant" && (
            <Field label="時間（秒）" value={common(clicks.map(({ seconds }) => seconds))} edits={edits} read={readSeconds} onSave={(seconds) => onLatest((now) => showAll(now, { seconds }))} />
          )}
        </section>
      )}
    </>
  );
}

function Segments({ label, value, options, onChoose }: { label: string; value: string | Mixed; options: Option[]; onChoose: (value: string) => void }) {
  return (
    <div className="segments" role="group" aria-label={spokenOf(label, value)}>
      {options.map(({ value: to, name }) => (
        <button key={to} type="button" tabIndex={0} aria-pressed={to === value} onClick={() => onChoose(to)}>
          {name}
        </button>
      ))}
    </div>
  );
}
