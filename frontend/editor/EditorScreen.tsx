import { useEffect, useMemo, useState } from "react";
import { ConfirmDialog, type Failure, FailureDialog, type Naming, renaming } from "../files/Dialogs.tsx";
import { deletion } from "../files/library.ts";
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
  renameFile,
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
import { deletingOn, openPage, shownPage, withShownPage } from "./panels/pages.ts";
import { fillOf, framesOf, nextName, selectionAfterRefusal, toolOf, type Working, workingOn } from "./tools/frames.ts";
import { ToolBar } from "./tools/ToolBar.tsx";

const ignore = () => {};

const NOT_CHANGED: Failure = { title: "変更できませんでした", reason: "もう一度試してください。" };

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  onNaming: (naming: Naming) => void;
  onAsking: (asking: boolean) => void;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, onNaming, onAsking, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [working, setWorking] = useState<Working>({});
  const [refused, setRefused] = useState<Failure>();
  const [deletingId, setDeleting] = useState<string>();
  const [opened, setOpened] = useState<string[]>([]);

  const pages = file?.document.pages ?? [];
  const known = withShownPage(opened, pages);
  if (known !== opened) setOpened(known);
  const page = shownPage(known, pages);
  const deleting = deletingOn(pages, deletingId);
  if (deletingId && (!deleting || deleting.last)) setDeleting(undefined);
  if (deleting?.last) setRefused({ title: `「${deleting.name}」を削除できません`, reason: "ページは、1つ以上必要です。" });
  const { selected, chosen } = workingOn(working, page?.id);
  if (working.page !== page?.id) setWorking(workingOn(working, page?.id));
  const tool = toolOf(chosen, page);
  const frame = file && page && framesOf(file.document, page).find(({ id }) => id === selected);

  const change = (send: (revision: number) => Promise<number>) =>
    edits.edit(send).catch((error) => {
      setRefused(NOT_CHANGED);
      throw error;
    });
  const place = (rect: Rect) => {
    const id = crypto.randomUUID();
    setWorking((now) => ({ page: now.page, selected: id }));
    return change((revision) =>
      createFrame(fileId, revision, { id, page: page!.id, name: nextName(file!.document, page!), ...rect }),
    ).catch((error) => {
      setWorking((now) => ({ ...now, selected: selectionAfterRefusal(now.selected, id, selected) }));
      throw error;
    });
  };
  const open = (id: string) => setOpened(openPage(known, id));
  const changePages = (send: (revision: number) => Promise<number>) =>
    edits.confirmThenEdit(send).catch(() => setRefused(NOT_CHANGED));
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

  const asking = !!deleting;
  useEffect(() => {
    onAsking(asking);
    return () => onAsking(false);
  }, [onAsking, asking]);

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
      if (!file || undoTarget(command, document.activeElement, covered || !!refused) !== "file") return;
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
          <h1 className="name">
            {file && (
              <button
                type="button"
                title="名前を変える"
                onClick={() => onNaming(renaming(file.document.name, (name) => renameFile(fileId, name)))}
              >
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
        </div>
        <ToolBar tool={tool} onChoose={(chosen) => setWorking((now) => ({ ...now, chosen }))} />
        <div className="side" />
      </header>
      <div className="workspace">
        <PageList
          pages={pages}
          shown={page}
          onOpen={open}
          onAdd={() => addPage((revision, id) => createPage(fileId, revision, id))}
          onRename={({ id, name }) =>
            onNaming(renaming(name, (name) => edits.edit((revision) => renamePage(fileId, revision, id, name))))
          }
          onDuplicate={(original) => addPage((revision, id) => duplicatePage(fileId, revision, original, id))}
          onMove={(id, by) => changePages((revision) => movePage(fileId, revision, id, by))}
          onDelete={setDeleting}
        />
        <main className="editor" aria-label="キャンバス">
          {latest.status === "failed" && (
            <RefreshFailed message="最新の内容を読み込めませんでした。" onRetry={latest.retry} />
          )}
          {file && (
            <Canvas
              snapshot={file}
              page={page}
              covered={covered || !!refused}
              tool={tool}
              selected={selected}
              onPlace={place}
              onSelect={(selected) => setWorking((now) => ({ ...now, selected }))}
            />
          )}
        </main>
        <DesignPanel frame={frame} fill={frame && fillOf(file.document, page, frame.id)} edits={edits} onChange={changeSelected} />
      </div>
      {deletingId && deleting && (
        <ConfirmDialog
          {...deletion("ページ", deleting.name)}
          run={() => changePages((revision) => deletePage(fileId, revision, deletingId))}
          onClose={() => setDeleting(undefined)}
        />
      )}
      {refused && <FailureDialog {...refused} onClose={() => setRefused(undefined)} />}
    </>
  );
}
