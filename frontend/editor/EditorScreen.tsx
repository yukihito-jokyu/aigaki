import { type ReactNode, useEffect, useMemo } from "react";
import { undoTarget } from "../sync/commands.ts";
import { oneFile, onCommand, redo, undo } from "../sync/documents.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";

const ignore = () => {};

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  access: ReactNode;
  onRename: (name: string) => void;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, access, onRename, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;

  useEffect(() =>
    onCommand((command) => {
      if (!file || covered || undoTarget(command, document.activeElement) !== "file") return;
      if (command === "undo") undo(file.document.id, file.revision).catch(ignore);
      if (command === "redo") redo(file.document.id, file.revision).catch(ignore);
    }),
  );

  return (
    <>
      <header className="header">
        <button type="button" className="back" aria-label="ファイル一覧へ戻る" onClick={onBack}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <h1 className="name">
          {file && (
            <button type="button" title="名前を変える" onClick={() => onRename(file.document.name)}>
              {file.document.name}
            </button>
          )}
        </h1>
        {file && save && (
          <span className="save-state" role="status">
            {save.state === "failed" ? (
              <button type="button" className="save-failed" onClick={onFailure}>
                {saveLabel(save, file.revision)}
              </button>
            ) : (
              saveLabel(save, file.revision)
            )}
          </span>
        )}
        {access}
      </header>
      <main className="editor" aria-label="キャンバス">
        {latest.status === "failed" && (
          <RefreshFailed message="最新の内容を読み込めませんでした。" onRetry={latest.retry} />
        )}
        {file && <Canvas snapshot={file} covered={covered} />}
      </main>
    </>
  );
}
