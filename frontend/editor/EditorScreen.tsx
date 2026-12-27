import { type ReactNode, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { FailureDialog } from "../files/Dialogs.tsx";
import { commandOfKey, elementCommand, isTyping, toolCommand, undoTarget } from "../sync/commands.ts";
import {
  changeElements,
  createElement,
  deleteElements,
  duplicateElements,
  moveElements,
  oneFile,
  onCommand,
  redo,
  save as saveFile,
  setDraft,
  undo,
} from "../sync/documents.ts";
import { editing, onLatest, onRefused, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import type { ElementChange } from "./panels/values.ts";
import type { Arrangement } from "./tools/alignment.ts";
import { fallbacks, type Tool, toolOf } from "./tools/frames.ts";
import { arranged } from "./tools/gestures.ts";
import { chosenOf, outermost, piecesOf, targetsOf } from "./tools/selection.ts";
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
  onRename: (name: string) => void;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, access, onRename, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [chosen, setChosen] = useState<Tool>();
  const [selected, setSelected] = useState<string[]>([]);
  const [selectionBefore] = useState(fallbacks);
  const [refused, setRefused] = useState<typeof NOT_CHANGED>();

  const page = file?.document.pages?.[0];
  const tool = toolOf(chosen, page);
  const pieces = useMemo(() => (file ? piecesOf(file.document, page) : []), [file, page]);
  const chosenElements = file ? chosenOf(file.document, page, pieces, selected) : [];

  const change = (send: (revision: number) => Promise<number>, failure = NOT_CHANGED) =>
    onRefused(edits.confirmThenEdit(send), () => setRefused(failure));
  const place = (drawn: Drawn & { id: string }) => {
    const placed = [drawn.id];
    setChosen(undefined);
    setSelected(placed);
    return change((revision) =>
      createElement(fileId, revision, { ...drawn, page: page!.id, name: nameOfNew(file!.document, page!, drawn) }),
    ).catch((error) => {
      setSelected(selectionBefore(placed, selected));
      throw error;
    });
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
  const arrange = (arrangement: Arrangement) => {
    const send = onLatest(source.load, ({ document, revision }) => {
      const now = piecesOf(document, document.pages?.find(({ id }) => id === page?.id));
      return changeElements(fileId, revision, arranged(document, now, selected, arrangement));
    });
    change(send).catch(ignore);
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
      if (!file || covered || refused || undoTarget(command, document.activeElement) !== "file") return;
      edits.step((revision) => (command === "undo" ? undo : redo)(fileId, revision)).catch(ignore);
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
              <button type="button" title="名前を変える" onClick={() => onRename(file.document.name)}>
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
        <main className="editor" aria-label="キャンバス">
          {latest.status === "failed" && (
            <RefreshFailed message="最新の内容を読み込めませんでした。" onRetry={latest.retry} />
          )}
          {file && (
            <Canvas
              snapshot={file}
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
        <DesignPanel chosen={chosenElements} movable={outermost(pieces, selected).length} edits={edits} onChange={changeEach} onArrange={arrange} />
      </div>
      {refused && (
        <FailureDialog {...refused} onClose={() => setRefused(undefined)} />
      )}
    </>
  );
}
