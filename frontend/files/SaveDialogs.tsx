import { failureReason, lastSaved, type Save } from "../sync/saves.ts";
import { Modal } from "./Dialogs.tsx";

type SaveFailedProps = {
  failure: Save;
  lost: string[];
  onRetry: () => void;
  onSaveAs: () => void;
  onReturn: () => void;
  onQuit: () => void;
};

export function SaveFailed({ failure, lost, onRetry, onSaveAs, onReturn, onQuit }: SaveFailedProps) {
  return (
    <Modal onCancel={onReturn}>
      <h2>「{failure.document.name}」を保存できませんでした</h2>
      <p>{failureReason(failure)}編集中の内容は残っています。</p>
      <p className="last-saved">
        <span>最後に保存できた内容</span>
        {lastSaved(failure, new Date())}
      </p>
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
      {lost.length > 0 && (
        <div className="quit">
          <button type="button" onClick={onQuit}>
            保存せずに終了
          </button>
          <p>{lost.map((name) => `「${name}」`).join("")}の保存できていない編集は失われます。</p>
        </div>
      )}
    </Modal>
  );
}
