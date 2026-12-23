import { useEffect, useRef, useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { FailureDialog, NameDialog } from "./files/Dialogs.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";
import { SaveFailed } from "./files/SaveDialogs.tsx";
import { undoTarget } from "./sync/commands.ts";
import { allSaves, closeOthers, keepEditing, onCommand, openFile, quitWithoutSaving, save, saveAs } from "./sync/documents.ts";
import { failureToShow, lostByQuitting, type Save } from "./sync/saves.ts";
import { useLatest } from "./sync/useLatest.ts";

type Screen = { name: "files" } | { name: "editor"; fileId: string };

const ignore = () => {};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });
  const [seen, setSeen] = useState(0);
  const [chosen, setChosen] = useState<string>();
  const [copying, setCopying] = useState<Pick<Save, "document" | "alert">>();
  const [folderId, setFolderId] = useState<string>();
  const [unopened, setUnopened] = useState<string>();
  const opening = useRef(false);
  const latest = useLatest(allSaves, screen);
  const files = (latest.status === "ready" && latest.value.files) || [];
  const failure = failureToShow(files, seen, chosen);
  const lost = lostByQuitting(files);
  const editing = files.find(({ document }) => screen.name === "editor" && document.id === screen.fileId);
  const edit = (fileId: string) => setScreen({ name: "editor", fileId });
  const answered = ({ alert }: Pick<Save, "alert">) => {
    setSeen((seen) => Math.max(seen, alert));
    setChosen(undefined);
  };

  const open = async ({ id, name }: { id: string; name: string }) => {
    if (opening.current) return;
    opening.current = true;
    try {
      await openFile(id);
      await closeOthers(id).then(() => edit(id), ignore);
    } catch {
      setUnopened(name);
    } finally {
      opening.current = false;
    }
  };

  useEffect(() =>
    onCommand((command) => {
      if (undoTarget(command, document.activeElement) === "text") document.execCommand(command);
      if (copying || failure || !editing) return;
      if (command === "save") save(editing.document.id).catch(ignore);
      if (command === "saveAs") setCopying(editing);
    }),
  );

  return (
    <div className="window">
      <div className="titlebar" />
      {screen.name === "files" ? (
        <FilesScreen
          folderId={folderId}
          onFolder={setFolderId}
          onOpen={open}
          onSaveAs={(document) => setCopying({ document, alert: 0 })}
        />
      ) : (
        <EditorScreen
          key={screen.fileId}
          fileId={screen.fileId}
          save={editing}
          covered={!!(copying || failure)}
          onFailure={() => setChosen(screen.fileId)}
          onBack={() => setScreen({ name: "files" })}
        />
      )}
      {copying ? (
        <NameDialog
          title="別名で保存"
          action="保存"
          name={`${copying.document.name} コピー`}
          failed="別名で保存できませんでした。"
          onClose={() => setCopying(undefined)}
          save={async (name) => {
            const id = await saveAs(copying.document.id, name);
            answered(copying);
            await open({ id, name });
          }}
        />
      ) : (
        failure && (
          <SaveFailed
            key={failure.alert}
            failure={failure}
            lost={lost.map(({ document }) => document.name)}
            onRetry={() => {
              answered(failure);
              save(failure.document.id).catch(ignore);
            }}
            onSaveAs={() => setCopying(failure)}
            onReturn={() => {
              answered(failure);
              keepEditing().catch(ignore);
              edit(failure.document.id);
            }}
            onQuit={() => quitWithoutSaving(lost.map(({ document }) => document.id)).catch(ignore)}
          />
        )
      )}
      {unopened !== undefined && (
        <FailureDialog
          title={`「${unopened}」を開けません`}
          reason={`ファイルが壊れているか、対応していない形式です。${files.length > 0 ? "今のファイルはそのまま残っています。" : ""}`}
          onClose={() => setUnopened(undefined)}
        >
          <button type="button" className="button quiet" onClick={() => setUnopened(undefined)}>
            ほかのファイルを選ぶ
          </button>
        </FailureDialog>
      )}
    </div>
  );
}
