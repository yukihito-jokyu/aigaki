import { failureReason, lastCopied, lastSaved, type Save } from "../sync/saves.ts";
import { ArrivedDialog, Times } from "./Dialogs.tsx";

type SaveFailedProps = {
  failure: Save;
  lost: string[];
  chosen: boolean;
  onRetry: () => void;
  onSaveAs: () => void;
  onReturn: () => void;
  onQuit: () => void;
};

export function SaveFailed({ failure, lost, chosen, onRetry, onSaveAs, onReturn, onQuit }: SaveFailedProps) {
  return (
    <ArrivedDialog
      title={`「${failure.document.name}」を保存できませんでした`}
      chosen={chosen}
      onCancel={onReturn}
      answers={
        <>
          <div className="actions">
            <button type="button" className="button quiet" tabIndex={0} onClick={onReturn}>
              編集に戻る
            </button>
            <button type="button" className="button quiet" tabIndex={0} onClick={onSaveAs}>
              別名で保存
            </button>
            <button type="button" className="button" tabIndex={0} onClick={onRetry}>
              もう一度保存
            </button>
          </div>
          {lost.length > 0 && (
            <div className="quit">
              <button type="button" tabIndex={0} onClick={onQuit}>
                保存せずに終了
              </button>
              <p>{lost.map((name) => `「${name}」`).join("")}の保存できていない編集は失われます。</p>
            </div>
          )}
        </>
      }
    >
      <p>{failureReason(failure)}編集中の内容は残っています。</p>
      <Times
        rows={[
          ["最後に保存できた内容", lastSaved(failure, new Date())],
          ["復旧用のコピー", lastCopied(failure, new Date())],
        ]}
      />
    </ArrivedDialog>
  );
}
