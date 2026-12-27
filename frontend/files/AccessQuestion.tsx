import { type Ref, useEffect, useId, useState } from "react";
import { granted, type Permission, placeNames, whenAnswerable } from "../sync/access.ts";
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
  ref: Ref<HTMLElement>;
  question: Permission;
  chosen: string;
  onChoose: (level: string) => void;
  onOpen: (open: boolean) => void;
  onAnswered: (allowed: boolean) => void;
};

export function AccessQuestion({ ref, question, chosen, onChoose, onOpen, onAnswered }: AccessQuestionProps) {
  const { source, product, file } = question;
  const group = useId();
  const [level, setLevel] = useState(chosen);
  const [state, setState] = useState<"appeared" | "ready" | "saving" | "failed">("appeared");
  const closed = state === "appeared" || state === "saving";
  useEffect(() => whenAnswerable(() => setState("ready")), []);
  useEffect(() => {
    onOpen(!closed);
    return () => onOpen(false);
  }, [onOpen, closed]);
  const choose = (level: string) => {
    setLevel(level);
    onChoose(level);
  };
  const answer = (level: string) => {
    setState("saving");
    setAccess(source, file.id, level).then(() => onAnswered(level in granted), () => setState("failed"));
  };
  return (
    <section ref={ref} className="notice" aria-label="AIからの確認">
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
            <input type="radio" name={group} checked={level === choice} onChange={() => choose(choice)} />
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
      <div className="answers">
        <button type="button" className="button quiet" disabled={closed} onClick={() => answer("denied")}>
          許可しない
        </button>
        <button type="button" className="button" disabled={closed} onClick={() => answer(level)}>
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
        <button type="button" className="button quiet" onClick={onShow}>
          AI接続を見る
        </button>
        <button type="button" className="button" onClick={onClose}>
          閉じる
        </button>
      </div>
    </section>
  );
}
