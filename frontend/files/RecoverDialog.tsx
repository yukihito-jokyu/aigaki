import { useState } from "react";
import { failureReason, lastSaved, recoveryReason } from "../sync/saves.ts";
import { ArrivedDialog, Times } from "./Dialogs.tsx";

export type Unsaved = { id: string; name: string; restoredName: string; savedAt: number; copiedAt: number };

type RecoverDialogProps = { unsaved: Unsaved; recover: () => Promise<void>; onClose: () => void };

export function RecoverDialog({ unsaved, recover, onClose }: RecoverDialogProps) {
  const [state, setState] = useState<"ready" | "recovering" | { failure: string }>("ready");
  const recovering = state === "recovering";
  const { reason, newer } = recoveryReason(unsaved);
  const now = new Date();
  const time = (savedAt: number, bold: boolean) => {
    const written = lastSaved({ savedAt }, now);
    return bold ? <b>{written}</b> : written;
  };
  return (
    <ArrivedDialog
      title="保存前の編集が残っています"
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
      <p>{reason}</p>
      <Times
        rows={[
          ["保存済みのファイル", time(unsaved.savedAt, newer === "saved")],
          ["復旧できる内容", time(unsaved.copiedAt, newer === "copied")],
        ]}
      />
      <p className="soft">「{unsaved.restoredName}」という別のファイルで開きます。元のファイルは変わりません。</p>
      {typeof state === "object" && <p role="alert">復旧できませんでした。{state.failure}</p>}
    </ArrivedDialog>
  );
}
