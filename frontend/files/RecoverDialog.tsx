import { useState } from "react";
import { failureReason, lastSaved } from "../sync/saves.ts";
import { ArrivedDialog, Times } from "./Dialogs.tsx";

export type Unsaved = { id: string; name: string; restoredName: string; savedAt: number; copiedAt: number };

type RecoverDialogProps = { unsaved: Unsaved; recover: () => Promise<void>; onClose: () => void };

export function RecoverDialog({ unsaved, recover, onClose }: RecoverDialogProps) {
  const [state, setState] = useState<"ready" | "recovering" | { failure: string }>("ready");
  const recovering = state === "recovering";
  const now = new Date();
  return (
    <ArrivedDialog
      busy={recovering}
      onCancel={onClose}
      answers={
        <div className="actions">
          <button type="button" className="button quiet" tabIndex={0} onClick={onClose}>
            あとで
          </button>
          <button
            type="button"
            className="button"
            tabIndex={0}
            onClick={() => {
              setState("recovering");
              recover().then(onClose, ({ cause }) => setState({ failure: failureReason({ reason: cause }) }));
            }}
          >
            復旧して開く
          </button>
        </div>
      }
    >
      <h2>保存前の編集が残っています</h2>
      <p>「{unsaved.name}」は前回、保存が終わる前に閉じられました。</p>
      <Times
        rows={[
          ["保存済みのファイル", lastSaved(unsaved, now)],
          ["復旧できる内容", <b>{lastSaved({ savedAt: unsaved.copiedAt }, now)}</b>],
        ]}
      />
      <p className="soft">「{unsaved.restoredName}」という別のファイルで開きます。元のファイルは変わりません。</p>
      {typeof state === "object" && <p role="alert">復旧できませんでした。{state.failure}</p>}
    </ArrivedDialog>
  );
}
