import { useEffect, useMemo, useState } from "react";
import { FailureDialog, NameDialog } from "../files/Dialogs.tsx";
import type { Page } from "../render/document.ts";
import type { Rect } from "../render/scene.ts";
import { isTyping, undoTarget } from "../sync/commands.ts";
import {
  changeFrame,
  createFrame,
  createPage,
  deletePage,
  duplicatePage,
  movePage,
  oneFile,
  onCommand,
  redo,
  renamePage,
  save as saveFile,
  setDraft,
  undo,
} from "../sync/documents.ts";
import { editing } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { DesignPanel, type FrameChange } from "./panels/DesignPanel.tsx";
import { PageList } from "./panels/PageList.tsx";
import { openPage, shownPage, withShownPage } from "./panels/pages.ts";
import { fillOf, framesOf, nextName, selectionAfterRefusal, type Tool, toolOf } from "./tools/frames.ts";
import { ToolBar } from "./tools/ToolBar.tsx";

const ignore = () => {};

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [chosen, setChosen] = useState<Tool>();
  const [selected, setSelected] = useState<string>();
  const [refused, setRefused] = useState(false);
  const [opened, setOpened] = useState<string[]>([]);
  const [naming, setNaming] = useState<Page>();

  const pages = file?.document.pages ?? [];
  const known = withShownPage(opened, pages);
  if (known !== opened) setOpened(known);
  const page = shownPage(known, pages);
  const tool = toolOf(chosen, page);
  const frame = file && page && framesOf(file.document, page).find(({ id }) => id === selected);

  const change = (send: (revision: number) => Promise<number>) =>
    edits.edit(send).catch((error) => {
      setRefused(true);
      throw error;
    });
  const place = (rect: Rect) => {
    const id = crypto.randomUUID();
    setChosen(undefined);
    setSelected(id);
    return change((revision) =>
      createFrame(fileId, revision, { id, page: page!.id, name: nextName(file!.document, page!), ...rect }),
    ).catch((error) => {
      setSelected((now) => selectionAfterRefusal(now, id, selected));
      throw error;
    });
  };
  const open = (id: string) => {
    if (id === page?.id) return;
    setOpened(openPage(known, id));
    setSelected(undefined);
    setChosen(undefined);
  };
  const changePages = (send: (revision: number) => Promise<number>) => {
    edits.confirmThenEdit(send).catch(() => setRefused(true));
  };
  const addPage = (create: (revision: number, id: string) => Promise<number>) => {
    const id = crypto.randomUUID();
    changePages((revision) => create(revision, id));
    open(id);
  };
  const leave = () => {
    if (isTyping(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  const changeSelected = (to: FrameChange) => change((revision) => changeFrame(fileId, revision, frame!.id, to));

  useEffect(() => {
    if (file) edits.shown(file.revision);
  }, [edits, file]);

  useEffect(() =>
    onCommand((command) => {
      if (command === "confirm") {
        leave();
        edits.confirm().catch(ignore);
      }
      if (command === "save" && !covered) {
        leave();
        edits.save(() => saveFile(fileId)).catch(ignore);
      }
      if (!file || covered || refused || naming || undoTarget(command, document.activeElement) !== "file") return;
      edits.step((revision) => (command === "undo" ? undo : redo)(fileId, revision)).catch(ignore);
    }),
  );

  return (
    <>
      <header className="header">
        <div className="side">
          <button type="button" className="back" aria-label="ファイル一覧へ戻る" onClick={onBack}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <h1>{file?.document.name}</h1>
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
        </div>
        <ToolBar tool={tool} onChoose={setChosen} />
        <div className="side" />
      </header>
      <div className="workspace">
        <PageList
          pages={pages}
          shown={page}
          onOpen={open}
          onAdd={() => addPage((revision, id) => createPage(fileId, revision, id))}
          onRename={setNaming}
          onDuplicate={(original) => addPage((revision, id) => duplicatePage(fileId, revision, original, id))}
          onMove={(id, by) => changePages((revision) => movePage(fileId, revision, id, by))}
          onDelete={(id) => changePages((revision) => deletePage(fileId, revision, id))}
        />
        <main className="editor" aria-label="キャンバス">
          {latest.status === "failed" && (
            <RefreshFailed message="最新の内容を読み込めませんでした。" onRetry={latest.retry} />
          )}
          {file && <Canvas snapshot={file} page={page} tool={tool} selected={selected} onPlace={place} onSelect={setSelected} />}
        </main>
        <DesignPanel frame={frame} fill={frame && fillOf(file.document, page, frame.id)} edits={edits} onChange={changeSelected} />
      </div>
      {naming && (
        <NameDialog
          title="名前を変える"
          action="変える"
          name={naming.name}
          failed="名前を変えられませんでした。"
          save={(name) => edits.edit((revision) => renamePage(fileId, revision, naming.id, name))}
          onClose={() => setNaming(undefined)}
        />
      )}
      {refused && (
        <FailureDialog title="変更できませんでした" reason="もう一度試してください。" onClose={() => setRefused(false)} />
      )}
    </>
  );
}
