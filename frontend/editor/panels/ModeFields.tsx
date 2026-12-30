import type { Sent } from "../../sync/editing.ts";
import type { Chosen } from "../tools/selection.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, type Mixed, MODES, spokenOf } from "./values.ts";

export type PageModes = { file: string; page: string; onFile: (mode: string) => void; onPage: (mode: string) => void };

type ModeFieldsProps = PageModes & { chosen: Chosen[]; onChange: (changes: { [id: string]: ElementChange }) => Sent };

export function ModeFields({ file, page, onFile, onPage, chosen, onChange }: ModeFieldsProps) {
  const [name, above] = chosen.every(({ screen }) => screen) ? ["この画面", "ページに合わせる"] : ["このフレーム", "外側に合わせる"];
  return (
    <>
      <ModeField label="ファイル全体" value={file} onChoose={onFile} />
      <ModeField label="このページ" above="全体に合わせる" value={page} shown={page || file} onChoose={onPage} />
      {chosen.length > 0 && (
        <ModeField
          label={name}
          above={above}
          value={common(chosen.map(({ frame }) => frame!.mode))}
          shown={common(chosen.map(({ mode }) => mode))}
          onChoose={(mode) => onChange(changeAll(chosen, () => ({ mode }))).catch(() => {})}
        />
      )}
      <p>変数を使う色と数値だけが変わります。</p>
    </>
  );
}

type ModeFieldProps = { label: string; above?: string; value: string | Mixed; shown?: string | Mixed; onChoose: (mode: string) => void };

function ModeField({ label, above, value, shown, onChoose }: ModeFieldProps) {
  const now = value === "" && MODES.find(({ mode }) => mode === shown);
  const title = now ? `${label}（いまは${now.name}）` : label;
  return (
    <>
      <p>{title}</p>
      <div className="segments" role="group" aria-label={spokenOf(title, value)}>
        {[...(above ? [{ mode: "", name: above }] : []), ...MODES].map(({ mode, name }) => (
          <button key={mode} type="button" tabIndex={0} aria-pressed={mode === value} onClick={() => onChoose(mode)}>
            {name}
          </button>
        ))}
      </div>
    </>
  );
}
