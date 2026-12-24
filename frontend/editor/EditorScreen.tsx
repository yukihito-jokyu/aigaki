import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FailureDialog } from "../files/Dialogs.tsx";
import { sizeSeen, sourceOf } from "../render/images.ts";
import type { Rect } from "../render/scene.ts";
import { commandOfKey, elementCommand, isTyping, undoTarget } from "../sync/commands.ts";
import {
  changeElements,
  chooseImage,
  createFrame,
  deleteElements,
  duplicateElements,
  moveElements,
  oneFile,
  onCommand,
  placeImages,
  redo,
  replaceImage,
  save as saveFile,
  setDraft,
  takeImages,
  undo,
} from "../sync/documents.ts";
import { editing, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import type { ElementChange } from "./panels/values.ts";
import { fallbacks, nextName, type Tool, toolOf } from "./tools/frames.ts";
import { lookAt, notTaken, type Seen, type Spot, spotOfTool } from "./tools/pictures.ts";
import { chosenOf, type Point, piecesOf, targetsOf } from "./tools/selection.ts";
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
  onRename: (name: string) => void;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, onRename, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [chosen, setChosen] = useState<Tool>();
  const [selected, setSelected] = useState<string[]>([]);
  const [selectionBefore] = useState(fallbacks);
  const [refused, setRefused] = useState<typeof NOT_CHANGED>();
  const middle = useRef<() => Point | undefined>(null);

  const page = file?.document.pages?.[0];
  const tool = toolOf(chosen, page);
  const pieces = useMemo(() => (file ? piecesOf(file.document, page) : []), [file, page]);
  const chosenElements = file ? chosenOf(file.document, page, pieces, selected) : [];

  const change = (send: (revision: number) => Promise<number>, failure = NOT_CHANGED) =>
    edits.confirmThenEdit(send).catch((error) => {
      setRefused(failure);
      throw error;
    });
  const place = (rect: Rect) => {
    const id = crypto.randomUUID();
    const placed = [id];
    setChosen(undefined);
    setSelected(placed);
    return change((revision) =>
      createFrame(fileId, revision, { id, page: page!.id, name: nextName(file!.document, page!), ...rect }),
    ).catch((error) => {
      setSelected(selectionBefore(placed, selected));
      throw error;
    });
  };
  const take = (received: string, send: (revision: number, seen: Seen[]) => Promise<{ revision: number; placed?: string[] | null }>) => {
    change(async (revision) => {
      const taken = await takeImages(fileId, received);
      const { seen, refused } = await lookAt(taken.images ?? [], (image) => sizeSeen(sourceOf(fileId, image)));
      const all = [...(taken.refused ?? []), ...refused];
      if (all.length > 0) setRefused(notTaken(all));
      if (seen.length === 0) return revision;
      const sent = await send(revision, seen);
      if (sent.placed) {
        setChosen(undefined);
        setSelected(sent.placed);
      }
      return sent.revision;
    }).catch(ignore);
  };
  const placeDropped = (received: string, spot: Spot) => take(received, (revision, seen) => placeImages(fileId, revision, seen, spot));
  const placeChosen = async () => {
    const received = await chooseImage();
    const seen = middle.current?.();
    if (received && file && page && seen) placeDropped(received, spotOfTool(file.document, page, pieces, selected, seen));
  };
  const replace = async (image: string) => {
    const received = await chooseImage();
    if (received) take(received, async (revision, [seen]) => ({ revision: await replaceImage(fileId, revision, seen!, image) }));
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
      if (editSelected(commandOfKey(event))) event.preventDefault();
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
        <ToolBar tool={tool} onChoose={setChosen} onImage={() => placeChosen().catch(ignore)} />
        <div className="side" />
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
              middle={middle}
              onPlace={place}
              onSelect={setSelected}
              onMove={move}
              onChange={changeEach}
              onImages={placeDropped}
            />
          )}
        </main>
        <DesignPanel chosen={chosenElements} edits={edits} onChange={changeEach} onReplace={(image) => replace(image).catch(ignore)} />
      </div>
      {refused && (
        <FailureDialog {...refused} onClose={() => setRefused(undefined)} />
      )}
    </>
  );
}
