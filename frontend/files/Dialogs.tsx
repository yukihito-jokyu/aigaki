import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { whenAnswerable } from "../sync/access.ts";
import { unconfirmed } from "./library.ts";

type ModalProps = { returnsFocus?: boolean; onCancel?: () => void; children: ReactNode };

function Modal({ returnsFocus, onCancel, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useLayoutEffect(() => (returnsFocus ? () => dialog.current!.close() : undefined), [returnsFocus]);
  return (
    <dialog
      ref={dialog}
      className="modal"
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
    >
      {children}
    </dialog>
  );
}

type ArrivedDialogProps = { chosen?: boolean; busy?: boolean; onCancel: () => void; answers: ReactNode; children: ReactNode };

export function ArrivedDialog({ chosen = false, busy = false, onCancel, answers, children }: ArrivedDialogProps) {
  const [answerable, setAnswerable] = useState(chosen);
  useEffect(() => whenAnswerable(() => setAnswerable(true), document), []);
  const closed = !answerable || busy;
  return (
    <Modal returnsFocus onCancel={closed ? undefined : onCancel}>
      {children}
      <fieldset className="answers-lock" disabled={closed}>
        {answers}
      </fieldset>
    </Modal>
  );
}

export function Times({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="times">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export type Naming = { title: string; action: string; name: string; failed: string; returnsFocus?: boolean; save: (name: string) => Promise<void> };

export const renaming = (name: string, save: Naming["save"]): Naming => ({
  title: "名前を変える",
  action: "変える",
  name,
  failed: "名前を変えられませんでした。",
  save,
});

export function NameDialog({ title, action, name: initial, failed, returnsFocus, save, onClose }: Naming & { onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [state, setState] = useState<"ready" | "saving" | { failed: string }>("ready");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState("saving");
    save(name).then(onClose, (error) => setState({ failed: `${failed}${unconfirmed(error)}` }));
  };
  return (
    <Modal returnsFocus={returnsFocus} onCancel={state === "saving" ? undefined : onClose}>
      <form onSubmit={submit}>
        <h2>{title}</h2>
        <input aria-label="名前" value={name} onChange={(event) => setName(event.target.value)} />
        {typeof state === "object" && <p role="alert">{state.failed}</p>}
        <div className="actions">
          <button type="button" className="button quiet" tabIndex={0} disabled={state === "saving"} onClick={onClose}>
            キャンセル
          </button>
          <button type="submit" className="button" tabIndex={0} disabled={state === "saving" || !name.trim()}>
            {action}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export type Confirming = { title: string; text: string; action: string; run: () => Promise<void> };

export function ConfirmDialog({ title, text, action, run, onClose }: Confirming & { onClose: () => void }) {
  const [running, setRunning] = useState(false);
  const confirm = () => {
    setRunning(true);
    run().finally(onClose);
  };
  return (
    <Modal onCancel={running ? undefined : onClose}>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="actions">
        <button type="button" className="button quiet" tabIndex={0} disabled={running} onClick={onClose}>
          やめる
        </button>
        <button type="button" className="button" tabIndex={0} disabled={running} onClick={confirm}>
          {action}
        </button>
      </div>
    </Modal>
  );
}

export type Failure = { title: string; reason: string };

export function FailureDialog({ title, reason, typed = [], onClose, children }: Failure & { typed?: string[]; onClose: () => void; children?: ReactNode }) {
  return (
    <ArrivedDialog
      onCancel={onClose}
      answers={
        <div className="actions">
          {children}
          <button type="button" className="button" tabIndex={0} onClick={onClose}>
            閉じる
          </button>
        </div>
      }
    >
      <h2>{title}</h2>
      <p>{reason}</p>
      {typed.map((text, i) => (
        <textarea key={i} className="long-field" aria-label="打った文字" readOnly value={text} onFocus={({ target }) => target.select()} />
      ))}
    </ArrivedDialog>
  );
}
