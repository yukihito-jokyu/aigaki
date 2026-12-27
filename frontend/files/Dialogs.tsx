import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { unconfirmed } from "./library.ts";

export function Modal({ onCancel, children }: { onCancel?: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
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

export type Naming = { title: string; action: string; name: string; failed: string; save: (name: string) => Promise<void> };

export const renaming = (name: string, save: Naming["save"]): Naming => ({
  title: "名前を変える",
  action: "変える",
  name,
  failed: "名前を変えられませんでした。",
  save,
});

export function NameDialog({ title, action, name: initial, failed, save, onClose }: Naming & { onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [state, setState] = useState<"ready" | "saving" | { failed: string }>("ready");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState("saving");
    save(name).then(onClose, (error) => setState({ failed: `${failed}${unconfirmed(error)}` }));
  };
  return (
    <Modal onCancel={state === "saving" ? undefined : onClose}>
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
    <Modal onCancel={onClose}>
      <h2>{title}</h2>
      <p>{reason}</p>
      {typed.map((text, i) => (
        <textarea key={i} className="long-field" aria-label="打った文字" readOnly value={text} onFocus={({ target }) => target.select()} />
      ))}
      <div className="actions">
        {children}
        <button type="button" className="button" tabIndex={0} onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  );
}
