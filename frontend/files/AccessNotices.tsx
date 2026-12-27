import { type MouseEvent, useEffect, useRef, useState } from "react";
import {
  allowedNow,
  bellAction,
  chosenLevel,
  type Levels,
  type Permission,
  type Permissions,
  questionKey,
  questionToShow,
  stowAll,
  stowsQuestion,
  withLevel,
} from "../sync/access.ts";
import { AccessAllowed, AccessQuestion } from "./AccessQuestion.tsx";
import { BellIcon } from "./icons.tsx";

function shrinkInto(bell: HTMLElement, notice: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const [from, to] = [notice, bell].map((element) => element.getBoundingClientRect());
  const x = to.x + to.width / 2 - from.x - from.width / 2;
  const y = to.y + to.height / 2 - from.y - from.height / 2;
  const picture = notice.cloneNode(true) as HTMLElement;
  picture.inert = true;
  document.body.append(picture);
  const shrunk = { transform: `translate(${x}px, ${y}px) scale(${to.width / from.width})`, opacity: 0 };
  picture.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, shrunk], { duration: 300, easing: "ease-in" }).onfinish = () => picture.remove();
}

type AccessNoticesProps = {
  permissions?: Permissions;
  allowed?: Permission;
  onAllowed: (permission?: Permission) => void;
  onShow: () => void;
};

export function AccessNotices({ permissions, allowed, onAllowed, onShow }: AccessNoticesProps) {
  const [stowed, setStowed] = useState<string[]>([]);
  const [levels, setLevels] = useState<Levels>({});
  const [open, setOpen] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLElement>(null);
  const questions = permissions?.questions ?? [];
  const question = questionToShow(questions, stowed);
  const stillAllowed = permissions && allowedNow(permissions, allowed);

  const stow = () => {
    shrinkInto(bell.current!, notice.current!);
    setStowed(stowAll(questions));
    onAllowed(undefined);
  };
  useEffect(() => {
    const press = ({ target }: PointerEvent) => {
      if (stowsQuestion(open, target as Element)) stow();
    };
    addEventListener("pointerdown", press, true);
    return () => removeEventListener("pointerdown", press, true);
  });

  const pressBell = (press: MouseEvent) => {
    const action = bellAction(press, !!question, open);
    if (action === "show") setStowed([]);
    if (action === "stow") stow();
  };

  return (
    <>
      <button
        ref={bell}
        type="button"
        className="icon bell"
        title={questions.length > 0 ? "通知" : "通知はありません"}
        aria-label={questions.length > 0 ? `通知（答えていない確認 ${questions.length}件）` : "通知はありません"}
        aria-expanded={!!question}
        disabled={questions.length === 0}
        onClick={pressBell}
      >
        <BellIcon />
        {questions.length > 0 && <b>{questions.length}</b>}
      </button>
      {question ? (
        <AccessQuestion
          key={questionKey(question)}
          ref={notice}
          question={question}
          chosen={chosenLevel(levels, question)}
          onChoose={(level) => setLevels(withLevel(levels, question, level))}
          onOpen={setOpen}
          onAnswered={(yes) => {
            setLevels((levels) => withLevel(levels, question));
            onAllowed(yes ? question : undefined);
          }}
        />
      ) : (
        stillAllowed && <AccessAllowed permission={stillAllowed} onShow={onShow} onClose={() => onAllowed(undefined)} />
      )}
    </>
  );
}
