import { Modal } from "./Dialogs.tsx";

type SaveFailedProps = {
  name: string;
  lost: string[];
  onRetry: () => void;
  onSaveAs: () => void;
  onReturn: () => void;
  onQuit: () => void;
};

export function SaveFailed({ name, lost, onRetry, onSaveAs, onReturn, onQuit }: SaveFailedProps) {
  return (
    <Modal onCancel={onReturn}>
      <h2>「{name}」を保存できませんでした</h2>
      <p>編集中の内容は残っています。</p>
      {lost.length > 0 && (
        <p>保存せずに終了すると、{lost.map((name) => `「${name}」`).join("")}の保存できていない編集は失われます。</p>
      )}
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
        {lost.length > 0 && (
          <button type="button" className="button quiet" onClick={onQuit}>
            保存せずに終了
          </button>
        )}
      </div>
    </Modal>
  );
}
