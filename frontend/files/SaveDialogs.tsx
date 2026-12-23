import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";

function Modal({ onCancel, children }: { onCancel?: () => void; children: ReactNode }) {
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

export function SaveFailed({ name, onRetry, onSaveAs, onReturn }: { name: string; onRetry: () => void; onSaveAs: () => void; onReturn: () => void }) {
  return (
    <Modal onCancel={onReturn}>
      <h2>「{name}」を保存できませんでした</h2>
      <p>編集中の内容は残っています。</p>
      <div className="actions">
        <button type="button" className="button quiet" onClick={onReturn}>
          編集に戻る
        </button>
        <button type="button" className="button quiet" onClick={onSaveAs}>
          別名で保存
        </button>
        <button type="button" className="button" onClick={onRetry}>
          もう一度保存
        </button>
      </div>
    </Modal>
  );
}

export function SaveAs({ name: original, onSave, onCancel }: { name: string; onSave: (name: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(`${original} コピー`);
  const [state, setState] = useState<"ready" | "saving" | "failed">("ready");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState("saving");
    onSave(name).catch(() => setState("failed"));
  };
  return (
    <Modal onCancel={state === "saving" ? undefined : onCancel}>
      <form onSubmit={submit}>
        <h2>別名で保存</h2>
        <input aria-label="ファイル名" value={name} onChange={(event) => setName(event.target.value)} />
        {state === "failed" && <p role="alert">別名で保存できませんでした。</p>}
        <div className="actions">
          <button type="button" className="button quiet" disabled={state === "saving"} onClick={onCancel}>
            キャンセル
          </button>
          <button type="submit" className="button" disabled={state === "saving" || !name.trim()}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}
