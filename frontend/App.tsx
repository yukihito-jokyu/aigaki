import { useEffect, useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { type Failure, FailureDialog, NameDialog, type Naming } from "./files/Dialogs.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";
import { openFailure } from "./files/library.ts";
import { RecoverDialog, type Unsaved } from "./files/RecoverDialog.tsx";
import { SaveFailed } from "./files/SaveDialogs.tsx";
import { switching } from "./files/switching.ts";
import { undoInField, undoTarget } from "./sync/commands.ts";
import * as documents from "./sync/documents.ts";
import { failureToShow, lostByQuitting, modalToShow, type Save } from "./sync/saves.ts";
import { useLatest } from "./sync/useLatest.ts";

type Screen = { name: "files" } | { name: "editor"; fileId: string };

const ignore = () => {};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });
  const [seen, setSeen] = useState<number[]>([]);
  const [chosen, setChosen] = useState<string>();
  const [copying, setCopying] = useState<Pick<Save, "document" | "alert">>();
  const [naming, setNaming] = useState<Naming>();
  const [asking, setAsking] = useState(false);
  const [folderId, setFolderId] = useState<string>();
  const [closed, setClosed] = useState<string[]>([]);
  const [unopened, setUnopened] = useState<Failure>();
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  const latest = useLatest(documents.allSaves, screen);
  const files = (latest.status === "ready" && latest.value.files) || [];
  const failure = failureToShow(files, seen, chosen);
  const modal = modalToShow({ copying, naming, asking, failure, unsaved: unsaved[0] });
  const covered = !!modal;
  const lost = lostByQuitting(files);
  const editing = files.find(({ document }) => screen.name === "editor" && document.id === screen.fileId);
  const edit = (fileId: string) => setScreen({ name: "editor", fileId });
  const [{ open, create, saveAs, recover }] = useState(() => switching(documents, edit));
  const answered = ({ alert }: Pick<Save, "alert">) => {
    setSeen((seen) => [...seen, alert]);
    setChosen(undefined);
  };

  useEffect(() =>
    documents.onCommand((command) => {
      if (undoTarget(command, document.activeElement) === "text") undoInField(command, document);
      if (covered || !editing) return;
      if (command === "saveAs") setCopying(editing);
    }),
  );

  useEffect(() => {
    documents.unsavedCopies().then((copies) => setUnsaved(copies ?? []), ignore);
  }, []);

  return (
    <div className="window">
      <div className="titlebar" />
      {screen.name === "files" ? (
        <FilesScreen
          folderId={folderId}
          closed={closed}
          onFolder={setFolderId}
          onClosed={setClosed}
          onOpen={({ id, name }) =>
            open(id).catch((error) => setUnopened({ title: `「${name}」を開けません`, reason: openFailure(error) }))
          }
          onCreate={create}
          onSaveAs={(document) => setCopying({ document, alert: 0 })}
          onDeleted={() => setScreen({ name: "files" })}
        />
      ) : (
        <EditorScreen
          key={screen.fileId}
          fileId={screen.fileId}
          save={editing}
          covered={covered}
          onNaming={setNaming}
          onAsking={setAsking}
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
            await saveAs(copying.document.id, name);
            answered(copying);
          }}
        />
      ) : (
        modal === "failure" && failure && (
          <SaveFailed
            key={failure.alert}
            failure={failure}
            lost={lost.map(({ document }) => document.name)}
            onRetry={() => {
              answered(failure);
              documents.save(failure.document.id).catch(ignore);
            }}
            onSaveAs={() => setCopying(failure)}
            onReturn={() => {
              answered(failure);
              documents.keepEditing(failure.document.id).catch(ignore);
              edit(failure.document.id);
            }}
            onQuit={() => documents.quitWithoutSaving(lost.map(({ document }) => document.id)).catch(ignore)}
          />
        )
      )}
      {modal === "unsaved" && unsaved[0] && (
        <RecoverDialog
          key={unsaved[0].id}
          unsaved={unsaved[0]}
          recover={() => recover(unsaved[0].id)}
          onClose={() => setUnsaved((all) => all.slice(1))}
        />
      )}
      {naming && <NameDialog {...naming} onClose={() => setNaming(undefined)} />}
      {unopened && (
        <FailureDialog
          title={unopened.title}
          reason={`${unopened.reason}${files.length > 0 ? "今のファイルはそのまま残っています。" : ""}`}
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
