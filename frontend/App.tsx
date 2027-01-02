import { useEffect, useRef, useState } from "react";
import { EditorScreen } from "./editor/EditorScreen.tsx";
import { AccessNotices } from "./files/AccessNotices.tsx";
import { AccessPage } from "./files/AccessPage.tsx";
import { type Failure, FailureDialog, NameDialog, type Naming } from "./files/Dialogs.tsx";
import { FilesScreen } from "./files/FilesScreen.tsx";
import { openFailure } from "./files/library.ts";
import { RecoverDialog, type Unsaved } from "./files/RecoverDialog.tsx";
import { SaveFailed } from "./files/SaveDialogs.tsx";
import { editorOf, leaving, noticeOf, returnTo, type Screen, switching, withMissing } from "./files/switching.ts";
import { fileAccess, type Permission } from "./sync/access.ts";
import { dropStrayPresses, followConversion, undoInField, undoTarget } from "./sync/commands.ts";
import * as documents from "./sync/documents.ts";
import { failureToShow, indexWrites, lostByQuitting, modalToShow, type Save } from "./sync/saves.ts";
import { useLatest } from "./sync/useLatest.ts";

const converting = followConversion(document);
dropStrayPresses(document);

const ignore = () => {};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "files" });
  const [{ whenLeaving, whenConfirmed, unlessRefused, dropQuit, choose, leaveFor, stay }] = useState(() => leaving(setScreen));
  const [seen, setSeen] = useState<number[]>([]);
  const [chosen, setChosen] = useState<number>();
  const [copying, setCopying] = useState<Pick<Save, "document" | "alert">>();
  const [naming, setNaming] = useState<Naming>();
  const [asking, setAsking] = useState(false);
  const [folderId, setFolderId] = useState<string>();
  const [changes, setChanges] = useState(0);
  const [closed, setClosed] = useState<string[]>([]);
  const [unopened, setUnopened] = useState<Failure>();
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  const [allowed, setAllowed] = useState<Permission>();
  const pageSeen = useRef<string>(undefined);
  const latest = useLatest(documents.allSaves, screen);
  const files = (latest.status === "ready" && latest.value.files) || [];
  const access = useLatest(documents.access, screen, indexWrites(changes, files));
  const permissions = access.status === "loading" ? undefined : access.value;
  const failure = failureToShow(files, seen, chosen);
  const modal = modalToShow({ copying, naming, asking, failure, unsaved: unsaved[0] });
  const { missing, waiting, covered } = noticeOf(screen, { naming, copying, asking, failure, unsaved: unsaved[0] });
  const lost = lostByQuitting(files);
  const editing = files.find(({ document }) => screen.name === "editor" && document.id === screen.fileId);
  const badge = permissions && screen.name === "editor" && fileAccess(permissions, screen.fileId);
  const showFiles = () => void leaveFor({ name: "files" }).catch(ignore);
  const showAccess = () => void leaveFor({ name: "access" }).then(() => setAllowed(undefined), ignore);
  const edit = (fileId: string) => leaveFor({ name: "editor", fileId });
  const [{ open, create, saveAs, recover }] = useState(() =>
    switching({ ...documents, saveAs: whenConfirmed(documents.saveAs) }, () => {
      const { chosen, show } = choose();
      return { chosen, show: (fileId, copied) => show(editorOf(fileId, copied, pageSeen.current)) };
    }),
  );
  const answered = ({ alert }: Pick<Save, "alert">) => {
    setSeen((seen) => [...seen, alert]);
    setChosen(undefined);
  };

  useEffect(() =>
    documents.onCommand((command) => {
      if (undoTarget(command, document.activeElement) === "text" && !converting()) undoInField(command, document);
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
      {screen.name !== "editor" ? (
        <FilesScreen
          folderId={folderId}
          closed={closed}
          onFolder={(id) => {
            setFolderId(id);
            showFiles();
          }}
          changes={changes}
          onChange={() => setChanges((changes) => changes + 1)}
          onClosed={setClosed}
          onOpen={({ id, name }) =>
            open(id).catch((error) => setUnopened({ title: `「${name}」を開けません`, reason: openFailure(error) }))
          }
          onCreate={create}
          onSaveAs={(document) => setCopying({ document, alert: 0 })}
          onDeleted={showFiles}
          access={screen.name === "access" && <AccessPage latest={access} />}
          onAccess={showAccess}
        />
      ) : (
        <EditorScreen
          key={screen.fileId}
          fileId={screen.fileId}
          firstPage={screen.page}
          pageSeen={pageSeen}
          save={editing}
          covered={covered}
          missing={missing}
          waiting={waiting}
          onMissing={(fonts) => setScreen(withMissing(screen.fileId, fonts))}
          access={
            badge && (
              <button type="button" className="button quiet access" onClick={showAccess}>
                {badge}
              </button>
            )
          }
          onNaming={setNaming}
          onAsking={setAsking}
          onFailure={() => setChosen(editing?.alert)}
          whenLeaving={whenLeaving}
          onBack={showFiles}
        />
      )}
      <AccessNotices permissions={permissions} allowed={allowed} onAllowed={setAllowed} onShow={showAccess} />
      {copying ? (
        <NameDialog
          returnsFocus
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
            chosen={chosen === failure.alert}
            onRetry={() => {
              dropQuit();
              whenConfirmed(async () => {})()
                .catch(ignore)
                .then(() => {
                  answered(failure);
                  return documents.save(failure.document.id);
                })
                .catch(ignore);
            }}
            onSaveAs={() => dropQuit().then(() => setCopying(failure))}
            onReturn={() => {
              const shown = editing?.document.id === failure.document.id;
              returnTo(failure.document.id, documents, shown ? stay : edit).then(() => answered(failure), ignore);
            }}
            onQuit={() => unlessRefused(() => documents.quitWithoutSaving(lost.map(({ document }) => document.id))).catch(ignore)}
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
          <button type="button" className="button quiet" tabIndex={0} onClick={() => setUnopened(undefined)}>
            ほかのファイルを選ぶ
          </button>
        </FailureDialog>
      )}
    </div>
  );
}
