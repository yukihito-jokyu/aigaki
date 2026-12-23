import { useMemo } from "react";
import { oneFile } from "../sync/documents.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./Canvas.tsx";

export function EditorScreen({ fileId, onBack }: { fileId: string; onBack: () => void }) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;

  return (
    <div className="screen">
      <header className="bar">
        <button type="button" className="back" aria-label="ファイル一覧へ戻る" onClick={onBack}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <h1>{file?.document.name}</h1>
      </header>
      <main className="editor" aria-label="キャンバス">
        {latest.status === "failed" && (
          <RefreshFailed message="最新の内容を読み込めませんでした。" onRetry={latest.retry} />
        )}
        {file && <Canvas snapshot={file} />}
      </main>
    </div>
  );
}
