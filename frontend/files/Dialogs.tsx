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
  useEffect(() => {
    const answer = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.keyCode === 229 || event.defaultPrevented) return;
      // ダイアログの背景は画面全体を覆うので、左上の点には、いちばん上のダイアログがある。
      if (!dialog.current?.contains(document.elementFromPoint(0, 0))) return;
      event.preventDefault();
      onCancel?.();
    };
    window.addEventListener("keydown", answer);
    return () => window.removeEventListener("keydown", answer);
  });
  return (
    <dialog ref={dialog} className="modal" aria-labelledby={heading}>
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
      <fieldset className="answers-lock" disabled={closed}>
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
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.select(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState("saving");
    save(name).then(onClose, (error) => setState({ failed: `${failed}${unconfirmed(error)}` }));
  };
  return (
    <Modal title={title} returnsFocus={returnsFocus} onCancel={state === "saving" ? undefined : onClose}>
      <form onSubmit={submit}>
        <input ref={field} aria-label="名前" value={name} onChange={(event) => setName(event.target.value)} />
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

type ConfirmDialogProps = Confirming & { rows?: Rows; other?: { name: string; run: () => void }; onClose: () => void };

export function ConfirmDialog({ title, text, rows = [], action, run, other, onClose }: ConfirmDialogProps) {
  const [running, setRunning] = useState(false);
  const confirm = () => {
    setRunning(true);
    run().finally(onClose);
  };
  return (
    <Modal title={title} onCancel={running ? undefined : onClose}>
      <p>{text}</p>
      {rows.length > 0 && <Times rows={rows} />}
      <div className="actions">
        <button type="button" className="button quiet" tabIndex={0} disabled={running} onClick={onClose}>
          やめる
        </button>
        {other && (
          <button type="button" className="button quiet" tabIndex={0} disabled={running} onClick={other.run}>
            {other.name}
          </button>
        )}
        <button type="button" className="button" tabIndex={0} disabled={running} onClick={confirm}>
          {action}
        </button>
      </div>
    </Modal>
  );
}

export type Failure = { title: string; reason: string; rows?: Rows };

type FailureDialogProps = Failure & { typed?: string[]; close?: string; next?: { name: string; run: () => void }; onClose: () => void; children?: ReactNode };

export function FailureDialog({ title, reason, rows, typed = [], close = "閉じる", next, onClose, children }: FailureDialogProps) {
  return (
    <ArrivedDialog
      title={title}
      onCancel={onClose}
      answers={
        <div className="actions">
          {children}
          <button type="button" className={next ? "button quiet" : "button"} tabIndex={0} onClick={onClose}>
            {close}
          </button>
          {next && (
            <button type="button" className="button" tabIndex={0} onClick={next.run}>
              {next.name}
            </button>
          )}
        </div>
      }
    >
      <p>{reason}</p>
      {rows && <Times rows={rows} />}
      {typed.map((text, i) => (
        <textarea key={i} className="long-field" aria-label="打った文字" readOnly value={text} onFocus={({ target }) => target.select()} />
      ))}
    </ArrivedDialog>
  );
}
