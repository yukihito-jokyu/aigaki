import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { FailureDialog, type Naming, renaming } from "../files/Dialogs.tsx";
import type { Rect } from "../render/scene.ts";
import { commandOfKey, elementCommand, isTyping, undoTarget } from "../sync/commands.ts";
import {
  changeElements,
  createFrame,
  deleteElements,
  duplicateElements,
  groupElements,
  hideElements,
  lockElements,
  moveElements,
  oneFile,
  onCommand,
  placeElements,
  redo,
  renameFile,
  save as saveFile,
  setDraft,
  stepElements,
  undo,
  ungroupElements,
} from "../sync/documents.ts";
import { editing, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import { LayerList } from "./panels/LayerList.tsx";
import { LayerMenu } from "./panels/LayerMenu.tsx";
import { type Action, actionsOf, type Drop, editable, layersOf, regrouped, shiftsInto, ungrouped } from "./panels/layers.ts";
import type { ElementChange } from "./panels/values.ts";
import { fallbacks, nextName, numbered, type Tool, toolOf } from "./tools/frames.ts";
import { reshaped } from "./tools/gestures.ts";
import { chosenOf, menuTargets, piecesOf, targetsOf } from "./tools/selection.ts";
import { ToolBar } from "./tools/ToolBar.tsx";

const ignore = () => {};

const BESIDE = 16;

const NOT_CHANGED = { title: "変更できませんでした", reason: "もう一度試してください。" };
const NOT_DELETED = {
  title: "削除できませんでした",
  reason: "ほかの要素の移動先になっているか、中にロックした要素があります。",
};
const NOT_UNGROUPED = { title: "グループを解除できませんでした", reason: "中にロックした要素があります。" };

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  onNaming: (naming: Naming) => void;
  onFailure: () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, onNaming, onFailure, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const file = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [chosen, setChosen] = useState<Tool>();
  const [selected, setSelected] = useState<string[]>([]);
  const [selectionBefore] = useState(fallbacks);
  const [refused, setRefused] = useState<typeof NOT_CHANGED>();
  const [menu, setMenu] = useState<{ ids: string[]; x: number; y: number }>();

  const page = file?.document.pages?.[0];
  const tool = toolOf(chosen, page);
  const pieces = useMemo(() => (file ? piecesOf(file.document, page) : []), [file, page]);
  const layers = useMemo(() => (file ? layersOf(file.document, page) : new Map()), [file, page]);
  const actions = menu ? actionsOf(layers, menu.ids) : [];
  if (menu && actions.length === 0) setMenu(undefined);
  const [shown, setShown] = useState(layers);
  if (shown !== layers) {
    setShown(layers);
    setSelected(regrouped(shown, layers, selected));
  }
  const chosenElements = file ? chosenOf(file.document, page, pieces, selected) : [];

  const change = (send: (revision: number) => Promise<number>, failure = NOT_CHANGED) =>
    edits.confirmThenEdit(send).catch((error) => {
      flushSync(() => setRefused(failure));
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
  const group = (ids: string[]) => {
    const as = crypto.randomUUID();
    const grouped = [as];
    const name = numbered("グループ", [...layers.values()].map(({ element }) => element.name));
    const giveUp = () => setSelected(selectionBefore(grouped, selected));
    flushSync(() => setSelected(grouped));
    change(whenUnchanged((revision) => groupElements(fileId, revision, ids, as, name), giveUp)).catch(giveUp);
  };
  const ungroup = (ids: string[]) => {
    const inside = ungrouped(layers, ids);
    setSelected(inside);
    change((revision) => ungroupElements(fileId, revision, ids), NOT_UNGROUPED).catch(() => setSelected(selectionBefore(inside, selected)));
  };
  const placeLayers = (ids: string[], { parent, before }: Drop) => {
    const moving = editable(layers, ids);
    const by = shiftsInto(layers, pieces, moving, { parent, before });
    change((revision) => placeElements(fileId, revision, moving, { page: page!.id, parent, before }, by)).catch(ignore);
  };
  const act = (action: Action, ids: string[]) => {
    const send = (edit: (revision: number) => Promise<number>) => void change(edit).catch(ignore);
    switch (action) {
      case "rename": {
        const { id, element } = layers.get(ids[0]!)!;
        return onNaming(
          renaming(element.name, (name) => edits.confirmThenEdit((revision) => changeElements(fileId, revision, { [id]: { name } }))),
        );
      }
      case "duplicate":
        return duplicate(ids);
      case "group":
        return group(ids);
      case "ungroup":
        return ungroup(ids);
      case "forward":
      case "backward":
        return send((revision) => stepElements(fileId, revision, ids, action === "forward"));
      case "hide":
      case "show":
        return send((revision) => hideElements(fileId, revision, ids, action === "hide"));
      case "lock":
      case "unlock":
        return send((revision) => lockElements(fileId, revision, ids, action === "lock"));
      case "delete":
        return remove(ids);
    }
  };
  const openMenu = (ids: string[], x: number, y: number) => {
    if (editable(layers, ids).length > 0) setSelected(ids);
    setMenu({ ids: menuTargets(file!.document, pieces, ids), x, y });
  };
  const back = () => {
    leave();
    edits.finish().then(onBack, ignore);
  };
  const editSelected = (command: string | undefined) => {
    if (!file || covered || refused) return false;
    const chosenCommand = elementCommand(command, document.activeElement);
    const ids = targetsOf(file.document, pieces, selected);
    if (!chosenCommand || ids.length === 0) return false;
    act(chosenCommand, ids);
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
          <button type="button" className="back" aria-label="ファイル一覧へ戻る" onClick={back}>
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
        <div className="side" />
      </header>
      <div className="workspace">
        <LayerList layers={layers} selected={selected} covered={covered || !!refused} onSelect={setSelected} onMenu={openMenu} onPlace={placeLayers} onFix={(id, fix) => act(fix, [id])} />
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
              onMenu={openMenu}
            />
          )}
        </main>
        <DesignPanel chosen={chosenElements} edits={edits} onChange={(changes) => changeEach(reshaped(file!.document, pieces, changes))} />
      </div>
      {menu && actions.length > 0 && (
        <LayerMenu {...menu} actions={actions} onAct={(action) => act(action, menu.ids.filter((id) => layers.has(id)))} onClose={() => setMenu(undefined)} />
      )}
      {refused && (
        <FailureDialog {...refused} onClose={() => setRefused(undefined)} />
      )}
    </>
  );
}
