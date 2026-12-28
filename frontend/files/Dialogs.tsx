import { type FormEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { whenAnswerable } from "../sync/access.ts";
import { unconfirmed } from "./library.ts";

type ModalProps = { title: string; returnsFocus?: boolean; onCancel?: () => void; children: ReactNode };

function Modal({ title, returnsFocus, onCancel, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => dialog.current?.showModal(), []);
  useLayoutEffect(() => {
    const opened = dialog.current!;
    return returnsFocus ? () => opened.close() : undefined;
  }, [returnsFocus]);
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
    >
      <h2 id={heading}>{title}</h2>
      {children}
    </dialog>
  );
}

type ArrivedDialogProps = { title: string; chosen?: boolean; busy?: boolean; onCancel: () => void; answers: ReactNode; children: ReactNode };

function leaveList() {
  const field = document.querySelector<HTMLElement>("[aria-haspopup=listbox][aria-expanded=true]");
  field?.click();
  field?.focus();
}

export function ArrivedDialog({ title, chosen = false, busy = false, onCancel, answers, children }: ArrivedDialogProps) {
  const [answerable, setAnswerable] = useState(chosen);
  useEffect(() => whenAnswerable(() => setAnswerable(true), document), []);
  useLayoutEffect(leaveList, []);
  const closed = !answerable || busy;
  return (
    <Modal title={title} returnsFocus onCancel={closed ? undefined : onCancel}>
      {children}
      <fieldset className="answers-lock" disabled={closed} style={{ pointerEvents: closed ? "none" : undefined }}>
        {answers}
      </fieldset>
    </Modal>
  );
}

export type Rows = [label: string, value: ReactNode][];

export function Times({ rows }: { rows: Rows }) {
  return (
    <dl className="times">
      {rows.map(([label, value], i) => (
        <div key={i}>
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
    <Modal title={title} returnsFocus={returnsFocus} onCancel={state === "saving" ? undefined : onClose}>
      <form onSubmit={submit}>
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

export type Confirming = { title: string; text: string; rows?: Rows; cancel?: string; action: string; run: () => Promise<void> };

export function ConfirmDialog({ title, text, rows, cancel = "やめる", action, run, arrived = false, onClose }: Confirming & { arrived?: boolean; onClose: () => void }) {
  const [running, setRunning] = useState(false);
  const confirm = () => {
    setRunning(true);
    run().finally(onClose);
  };
  const shown = (
    <>
      <p>{text}</p>
      {rows && <Times rows={rows} />}
    </>
  );
  const answers = (
    <div className="actions">
      <button type="button" className="button quiet" tabIndex={0} disabled={running} onClick={onClose}>
        {cancel}
      </button>
      <button type="button" className="button" tabIndex={0} disabled={running} onClick={confirm}>
        {action}
      </button>
    </div>
  );
  return arrived ? (
    <ArrivedDialog title={title} busy={running} onCancel={onClose} answers={answers}>
      {shown}
    </ArrivedDialog>
  ) : (
    <Modal title={title} onCancel={running ? undefined : onClose}>
      {shown}
      {answers}
    </Modal>
  );
}

export type Failure = { title: string; reason: string };

export function FailureDialog({ title, reason, typed = [], onClose, children }: Failure & { typed?: string[]; onClose: () => void; children?: ReactNode }) {
  return (
    <ArrivedDialog
      title={title}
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
      <p>{reason}</p>
      {typed.map((text, i) => (
        <textarea key={i} className="long-field" aria-label="打った文字" readOnly value={text} onFocus={({ target }) => target.select()} />
      ))}
    </ArrivedDialog>
  );
}
