import { useEffect, useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";
import { SaveAs, SaveFailed } from "./files/SaveDialogs.tsx";
import { allSaves, keepEditing, onCommand, quitWithoutSaving, save, saveAs } from "./sync/documents.ts";
import { failureToShow, lostByQuitting, type Save } from "./sync/saves.ts";
import { useLatest } from "./sync/useLatest.ts";

type Screen = { name: "files" } | { name: "editor"; fileId: string };

const ignore = () => {};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });
  const [seen, setSeen] = useState<number[]>([]);
  const [chosen, setChosen] = useState<string>();
  const [copying, setCopying] = useState<Save>();
  const latest = useLatest(allSaves);
  const files = (latest.status === "ready" && latest.value.files) || [];
  const failure = failureToShow(files, seen, chosen);
  const lost = lostByQuitting(files);
  const editing = files.find(({ document }) => screen.name === "editor" && document.id === screen.fileId);
  const edit = (fileId: string) => setScreen({ name: "editor", fileId });
  const answered = ({ alert }: Save) => {
    setSeen((seen) => [...seen, alert]);
    setChosen(undefined);
  };

  useEffect(() =>
    onCommand((command) => {
      if (copying && (command === "undo" || command === "redo")) document.execCommand(command);
      if (copying || failure || !editing) return;
      if (command === "save") save(editing.document.id).catch(ignore);
      if (command === "saveAs") setCopying(editing);
    }),
  );

  return (
    <div className="window">
      <div className="titlebar" />
      {screen.name === "files" ? (
        <FilesScreen onOpen={edit} />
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
        <SaveAs
          name={copying.document.name}
          onCancel={() => setCopying(undefined)}
          onSave={async (name) => {
            edit(await saveAs(copying.document.id, name));
            answered(copying);
            setCopying(undefined);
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
    </div>
  );
}
