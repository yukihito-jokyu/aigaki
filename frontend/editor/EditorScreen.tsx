import { type ReactNode, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog, FailureDialog, type Naming, renaming } from "../files/Dialogs.tsx";
import { deletion } from "../files/library.ts";
import { commandOfKey, elementCommand, isTyping, toolCommand, undoTarget } from "../sync/commands.ts";
import {
  changeElements,
  createElement,
  createPage,
  deleteElements,
  deletePage,
  duplicateElements,
  duplicatePage,
  moveElements,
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
import { editing, onRefused, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import { PageList } from "./panels/PageList.tsx";
import { openChanged, openPage, shownPage, withShownPage } from "./panels/pages.ts";
import type { ElementChange } from "./panels/values.ts";
import { fallbacks, type Tool, toolOf, type Working, workingOn } from "./tools/frames.ts";
import { chosenOf, piecesOf, targetsOf } from "./tools/selection.ts";
import { type Drawn, nameOfNew } from "./tools/shapes.ts";
import { ToolBar } from "./tools/ToolBar.tsx";

const ignore = () => {};

const BESIDE = 16;

const NOT_CHANGED = { title: "変更できませんでした", reason: "もう一度試してください。" };
const NOT_DELETED = {
  title: "削除できませんでした",
  reason: "ほかの要素の移動先になっているか、中にロックした要素があります。",
};

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  access: ReactNode;
  onNaming: (naming: Naming) => void;
  onAsking: (asking: boolean) => void;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, access, onNaming, onAsking, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [working, setWorking] = useState<Working>({ selected: [] });
  const [selectionBefore] = useState(fallbacks);
  const [refused, setRefused] = useState<typeof NOT_CHANGED>();
  const [deletingId, setDeleting] = useState<string>();
  const [opened, setOpened] = useState<string[]>([]);

  const pages = file?.document.pages ?? [];
  const known = withShownPage(opened, pages);
  if (known !== opened) setOpened(known);
  const page = shownPage(known, pages);
  const deleting = pages.find(({ id }) => id === deletingId);
  if (deletingId && !deleting) setDeleting(undefined);
  const { selected, chosen } = workingOn(working, page?.id);
  if (working.page !== page?.id) setWorking(workingOn(working, page?.id));
  const setSelected = (next: string[] | ((now: string[]) => string[])) =>
    setWorking((now) => ({ ...now, selected: typeof next === "function" ? next(now.selected) : next }));
  const setChosen = (chosen: Tool) => setWorking((now) => ({ ...now, chosen }));
  const tool = toolOf(chosen, page);
  const pieces = useMemo(() => (file ? piecesOf(file.document, page) : []), [file, page]);
  const chosenElements = file ? chosenOf(file.document, page, pieces, selected) : [];

  const change = (send: (revision: number) => Promise<number>, failure = NOT_CHANGED) =>
    onRefused(edits.confirmThenEdit(send), () => setRefused(failure));
  const place = (drawn: Drawn & { id: string }) => {
    const placed = [drawn.id];
    setWorking((now) => ({ page: now.page, selected: placed }));
    return change((revision) =>
      createElement(fileId, revision, { ...drawn, page: page!.id, name: nameOfNew(file!.document, page!, drawn) }),
    ).catch((error) => {
      setSelected(selectionBefore(placed, selected));
      throw error;
    });
  };
  const open = (id: string) => setOpened(openPage(known, id));
  const changePages = (send: (revision: number) => Promise<number>) => change(send).catch(ignore);
  const addPage = (create: (revision: number, id: string) => Promise<number>) => {
    const id = crypto.randomUUID();
    changePages((revision) => create(revision, id));
    open(id);
  };
  const leave = () => {
    if (isTyping(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  const changeEach = (changes: { [id: string]: ElementChange }) => change((revision) => changeElements(fileId, revision, changes));
  const move = (ids: string[], dx: number, dy: number, into: { [id: string]: string }) =>
    change((revision) => moveElements(fileId, revision, ids, dx, dy, into));
  const duplicate = (ids: string[]) => {
    const as = Object.fromEntries(ids.map((id) => [id, crypto.randomUUID() as string]));
    const copies = Object.values(as);
    const giveUp = () => setSelected(selectionBefore(copies, selected));
    flushSync(() => setSelected(copies));
    change(whenUnchanged((revision) => duplicateElements(fileId, revision, as, BESIDE, BESIDE), giveUp)).catch(giveUp);
  };
  const remove = (ids: string[]) => {
    change((revision) => deleteElements(fileId, revision, ids), NOT_DELETED).catch(ignore);
  };
  const editSelected = (command: string | undefined) => {
    if (!file || covered || refused) return false;
    const chosenCommand = elementCommand(command, document.activeElement);
    const ids = targetsOf(file.document, pieces, selected);
    if (!chosenCommand || ids.length === 0) return false;
    (chosenCommand === "duplicate" ? duplicate : remove)(ids);
    return true;
  };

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
      editSelected(command);
      if (!file || undoTarget(command, document.activeElement, covered || !!refused) !== "file") return;
      edits
        .step(async (revision) => {
          const step = await (command === "undo" ? undo : redo)(fileId, revision);
          edits.whenShown(step.revision, () => setOpened((now) => openChanged(now, step.changed ?? [])));
          return step.revision;
        })
        .catch(ignore);
    }),
  );

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const command = commandOfKey(event);
      const drawing = toolCommand(command, document.activeElement, !!file && !covered && !refused);
      if (drawing) setChosen(drawing);
      if (drawing || editSelected(command)) event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });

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
        <ToolBar tool={tool} onChoose={setChosen} />
        <div className="side">{access}</div>
      </header>
      <div className="workspace">
        <PageList
          pages={pages}
          shown={page}
          covered={covered || !!refused}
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
              page={page?.id}
              covered={covered || !!refused}
              tool={tool}
              selected={selected}
              edits={edits}
              onPlace={place}
              onSelect={setSelected}
              onMove={move}
              onChange={changeEach}
            />
          )}
        </main>
        <DesignPanel chosen={chosenElements} edits={edits} onChange={changeEach} />
      </div>
      {deleting && (
        <ConfirmDialog
          {...deletion("ページ", deleting.name)}
          run={() => changePages((revision) => deletePage(fileId, revision, deleting.id))}
          onClose={() => setDeleting(undefined)}
        />
      )}
      {refused && (
        <FailureDialog {...refused} onClose={() => setRefused(undefined)} />
      )}
    </>
  );
}
