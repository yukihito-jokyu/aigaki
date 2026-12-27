import { type ReactNode, useEffect, useState } from "react";
import { Modal, Times } from "../../files/Dialogs.tsx";
import { whenAnswerable } from "../../sync/access.ts";
import { choosable, type Missing, type Replacing } from "../tools/missing.ts";
import { Choice } from "./Field.tsx";
import { faceOf, familiesOf, styleOptions, stylesOf } from "./faces.ts";
import { type Answer, answering, dialogOf, headingOf, inFamily, replaceable, rowsOf, UNANSWERED } from "./notice.ts";
import { useFaces } from "./TextFields.tsx";

type MissingFontsProps = { missing: Missing[]; waiting: boolean; onContinue: () => void; onReplace: (fonts: Replacing) => Promise<void> };

export function MissingFonts({ missing, waiting, onContinue, onReplace }: MissingFontsProps) {
  const [answer, setAnswer] = useState(UNANSWERED);
  const [{ begin, choose, leave, replace }] = useState(() => answering(setAnswer));
  const onLeave = () => leave(onContinue);
  const dialog = dialogOf(answer, waiting);
  if (!dialog) return null;
  if (dialog === "choosing") return <ReplaceFonts missing={missing} answer={answer} onLeave={onLeave} onChoose={choose} onReplace={() => replace(onReplace)} />;
  return (
    <Asking closing="このまま続ける" onLeave={onLeave} action={{ name: "書体を選び直す", run: begin }}>
      <h2>{headingOf(missing)}</h2>
      <p>
        このMacにないか、aigakiで使えない書体を、<span>別の書体で表示しています。</span><span>元の書体の指定は残ります。</span>
        <span>書体をMacに入れたら、aigakiを開き直してください。</span>
      </p>
      <div className="missing-fonts">
        {missing.map((one) => (
          <Times key={one.font} rows={rowsOf(one)} />
        ))}
      </div>
    </Asking>
  );
}

type ReplaceFontsProps = { missing: Missing[]; answer: Answer; onLeave: () => void; onChoose: (font: string, name: string) => void; onReplace: () => void };

export function ReplaceFonts({ missing, answer: { step, fonts, failed }, onLeave, onChoose, onReplace }: ReplaceFontsProps) {
  const found = useFaces();
  const faces = found ?? [];
  const saving = step === "saving";
  return (
    <Asking closing="戻る" saving={saving} onLeave={onLeave} action={{ name: "変える", disabled: !replaceable(missing, fonts), run: onReplace }}>
      <h2>書体を選び直す</h2>
      <p>使っている場所の書体を、選んだ書体にまとめて変えます。</p>
      <div className="missing-fonts">
        {missing.map((one) => {
          const { font, places, locked } = one;
          const now = fonts[font] ?? font;
          const family = font in fonts ? (faceOf(faces, now)?.family ?? now) : "";
          return (
            <fieldset key={font} disabled={saving}>
              <legend>
                <bdi>{font}</bdi>（{places}か所）
              </legend>
              {choosable(one) && (
                <div className="two">
                  <Choice
                    label="書体"
                    value={family}
                    loading={found ? undefined : "ほかの書体を読み込んでいます…"}
                    options={[{ value: "", name: font }, ...familiesOf(faces).map((family) => ({ value: family, name: family }))]}
                    onChoose={(family) => onChoose(font, inFamily(faces, family, { font, now }))}
                  />
                  <Choice label="太さ" value={now} options={styleOptions(stylesOf(faces, family))} onChoose={(name) => onChoose(font, name)} />
                </div>
              )}
              {locked > 0 && <p className="soft">{`ロック中の${locked}か所は変わりません。`}</p>}
            </fieldset>
          );
        })}
      </div>
      {failed && <p role="alert">{failed}</p>}
    </Asking>
  );
}

type Action = { name: string; disabled?: boolean; run: () => void };

type AskingProps = { closing: string; saving?: boolean; onLeave: () => void; action: Action; children: ReactNode };

function Asking({ closing, saving = false, onLeave, action, children }: AskingProps) {
  const [answerable, setAnswerable] = useState(false);
  useEffect(() => whenAnswerable(() => setAnswerable(true)), []);
  const closed = !answerable || saving;
  return (
    <Modal onCancel={closed ? undefined : onLeave}>
      {children}
      <div className="actions">
        <button type="button" className="button quiet" tabIndex={0} disabled={closed} onClick={onLeave}>
          {closing}
        </button>
        <button type="button" className="button" tabIndex={0} disabled={closed || action.disabled} onClick={action.run}>
          {action.name}
        </button>
      </div>
    </Modal>
  );
}
