import { useEffect, useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";
import { SaveAs, SaveFailed } from "./files/SaveDialogs.tsx";
import { allSaves, onCommand, redo, save, saveAs, undo } from "./sync/documents.ts";
import { nextFailure, type Save } from "./sync/saves.ts";
import { useLatest } from "./sync/useLatest.ts";

type Screen = { name: "files" } | { name: "editor"; fileId: string };

const ignore = () => {};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });
  const [seen, setSeen] = useState(0);
  const [copying, setCopying] = useState<Save>();
  const latest = useLatest(allSaves);
  const files = (latest.status === "ready" && latest.value.files) || [];
  const failure = nextFailure(files, seen);
  const editing = files.find(({ document }) => screen.name === "editor" && document.id === screen.fileId);
  const edit = (fileId: string) => setScreen({ name: "editor", fileId });

  useEffect(() =>
    onCommand((command) => {
      if (copying && (command === "undo" || command === "redo")) document.execCommand(command);
      if (copying || failure || !editing) return;
      const { document: file, revision } = editing;
      if (command === "save") save(file.id).catch(ignore);
      if (command === "saveAs") setCopying(editing);
      if (command === "undo") undo(file.id, revision).catch(ignore);
      if (command === "redo") redo(file.id, revision).catch(ignore);
    }),
  );

  return (
    <>
      {screen.name === "files" ? (
        <FilesScreen onOpen={edit} />
      ) : (
        <EditorScreen key={screen.fileId} fileId={screen.fileId} save={editing} onBack={() => setScreen({ name: "files" })} />
      )}
      {copying ? (
        <SaveAs
          name={copying.document.name}
          onCancel={() => setCopying(undefined)}
          onSave={async (name) => {
            edit(await saveAs(copying.document.id, name));
            setSeen((seen) => Math.max(seen, copying.alert));
            setCopying(undefined);
          }}
        />
      ) : (
        failure && (
          <SaveFailed
            key={failure.alert}
            name={failure.document.name}
            onRetry={() => {
              setSeen(failure.alert);
              save(failure.document.id).catch(ignore);
            }}
            onSaveAs={() => setCopying(failure)}
            onReturn={() => {
              setSeen(failure.alert);
              edit(failure.document.id);
            }}
          />
        )
      )}
    </>
  );
}
