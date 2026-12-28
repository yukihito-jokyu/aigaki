import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { type AnswerState, firstPress, granted, heldPress, isOpen, type Permission, placeNames, stowsQuestion, whenAnswerable } from "../sync/access.ts";
import { setAccess } from "../sync/documents.ts";
import { RightIcon } from "./icons.tsx";

const abilities: Record<string, string> = {
  readOnly: "読み取れます。変更はできません。",
  editable: "変更もできます。削除の前には確認します。",
};

export const Place = ({ permission }: { permission: Permission }) => (
  <ol className="place">
    {placeNames(permission).map((name, depth) => (
      <li key={depth}>
        {depth > 0 && <RightIcon />}
        <bdi>{name}</bdi>
      </li>
    ))}
  </ol>
);

type AccessQuestionProps = {
  question: Permission;
  level: string;
  onLevel: (level: string) => void;
  onStow: (notice: HTMLElement) => void;
  onAnswered: (allowed: boolean) => void;
};

export function AccessQuestion({ question, level, onLevel, onStow, onAnswered }: AccessQuestionProps) {
  const { source, product, file } = question;
  const group = useId();
  const notice = useRef<HTMLElement>(null);
  const [state, setState] = useState<AnswerState>("appeared");
  const open = isOpen(state);
  useEffect(() => whenAnswerable(() => setState("ready")), []);
  useLayoutEffect(() => {
    const press = ({ target }: PointerEvent) => {
      if (stowsQuestion(open, target as Element)) onStow(notice.current!);
    };
    addEventListener("pointerdown", press, true);
    return () => removeEventListener("pointerdown", press, true);
  });
  const answer = (level: string) => {
    setState("saving");
    setAccess(source, file.id, level).then(() => onAnswered(level in granted), () => setState("failed"));
  };
  return (
    <section ref={notice} className="notice" aria-label="AIからの確認">
      <div role="alert">
        <h2>
          {product}に「<bdi>{file.name}</bdi>」を<span>許可しますか？</span>
        </h2>
        <Place permission={question} />
        <p>いまは許可していないファイルです。</p>
      </div>
      <div className="levels">
        {Object.keys(abilities).map((choice) => (
          <label key={choice}>
            <input type="radio" tabIndex={0} name={group} checked={level === choice} onChange={() => onLevel(choice)} />
            <span>
              <b>{granted[choice]}</b>
              <br />
              {abilities[choice]}
            </span>
          </label>
        ))}
      </div>
      <p>読み取った文字や画像は、AIの設定により外部へ<span>送られることがあります。</span></p>
      {state === "failed" && <p role="alert">許可を変えられませんでした。もう一度試してください。</p>}
      <div
        className="answers"
        style={{ pointerEvents: open ? undefined : "none" }}
        onClickCapture={(event) => firstPress(event) || event.stopPropagation()}
        onKeyDown={(event) => heldPress(event) && event.preventDefault()}
      >
        <button type="button" className="button quiet" tabIndex={0} disabled={!open} onClick={() => answer("denied")}>
          許可しない
        </button>
        <button type="button" className="button" tabIndex={0} disabled={!open} onClick={() => answer(level)}>
          許可する
        </button>
      </div>
    </section>
  );
}

type AccessAllowedProps = { permission: Permission; onShow: () => void; onClose: () => void };

export function AccessAllowed({ permission: { product, file }, onShow, onClose }: AccessAllowedProps) {
  return (
    <section className="notice" role="status">
      <div>
        <h2>
          {product}に「<bdi>{file.name}</bdi>」を<span>許可しました</span>
        </h2>
        <p>あとから、AI接続の画面で変更や解除ができます。</p>
      </div>
      <div className="answers">
        <button type="button" className="button quiet" tabIndex={0} onClick={onShow}>
          AI接続を見る
        </button>
        <button type="button" className="button" tabIndex={0} onClick={onClose}>
          閉じる
        </button>
      </div>
    </section>
  );
}
