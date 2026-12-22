import { allFiles } from "../sync/documents.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { useLatest } from "../sync/useLatest.ts";

export function FilesScreen({ onOpen }: { onOpen: (fileId: string) => void }) {
  const latest = useLatest(allFiles);
  const files = latest.status === "loading" ? undefined : latest.value;

  return (
    <div className="screen">
      <header className="bar" />
      <main className="files">
        <h1>ファイル</h1>
        {latest.status === "failed" && (
          <RefreshFailed message="ファイルの一覧を読み込めませんでした。" onRetry={latest.retry} />
        )}
        <ul>
          {files?.map(({ document }) => (
            <li key={document.id}>
              <button type="button" className="file" onClick={() => onOpen(document.id)}>
                {document.name}
              </button>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
