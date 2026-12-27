import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog, FailureDialog, type Naming, renaming } from "../files/Dialogs.tsx";
import { deletion } from "../files/library.ts";
import { sizeSeen, sourceOf } from "../render/images.ts";
import { loadEngine } from "../render/load.ts";
import { commandOfKey, elementCommand, isTyping, toolCommand, undoTarget } from "../sync/commands.ts";
import {
  changeElements,
  chooseImage,
  createElement,
  createPage,
  createText,
  deleteElements,
  deletePage,
  duplicateElements,
  duplicatePage,
  groupElements,
  hideElements,
  lockElements,
  moveElements,
  movePage,
  oneFile,
  onCommand,
  placeElements,
  placeImages,
  redo,
  renameFile,
  renamePage,
  replaceImage,
  save as saveFile,
  setDraft,
  stepElements,
  takeImages,
  undo,
  ungroupElements,
} from "../sync/documents.ts";
import { editing, onLatest, onRefused, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import { LayerList } from "./panels/LayerList.tsx";
import { LayerMenu } from "./panels/LayerMenu.tsx";
import { type Action, actionsOf, type Drop, editable, layersOf, regrouped, shiftsInto, ungrouped } from "./panels/layers.ts";
import { PageList } from "./panels/PageList.tsx";
import { openPage, shownPage, withShownPage } from "./panels/pages.ts";
import type { Arrangement } from "./tools/alignment.ts";
import { fallbacks, numbered, placedOn, type Tool, toolOf, type Working, workingOn } from "./tools/frames.ts";
import { arranged, reshaped } from "./tools/gestures.ts";
import { lookAt, notTaken, type Seen, type Spot, spotOfTool } from "./tools/pictures.ts";
import { chosenOf, menuTargets, outermost, type Point, piecesOf, targetsOf } from "./tools/selection.ts";
import { type Drawn, nameOfNew } from "./tools/shapes.ts";
import { type Changes, keeping, NONE_KEPT, rewrite, saveChanges, save as saveWriting, touchesText, Unfit, withText, type Writing } from "./tools/texts.ts";
import { ToolBar } from "./tools/ToolBar.tsx";

const ignore = () => {};

const BESIDE = 16;

const NOT_CHANGED = { title: "変更できませんでした", reason: "もう一度試してください。" };
const TYPED = "打った文字は、まだファイルに入っていません。閉じる前にコピーできます。";
const NOT_DELETED = {
  title: "削除できませんでした",
  reason: "ほかの要素の移動先になっているか、中にロックした要素があります。",
};
const NOT_UNGROUPED = { title: "グループを解除できませんでした", reason: "中にロックした要素があります。" };

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  access: ReactNode;
  onNaming: (naming: Naming) => void;
  onAsking: (asking: boolean) => void;
  onFailure: () => void;
  whenLeaving: (confirm: () => Promise<void>) => () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, access, onNaming, onAsking, onFailure, whenLeaving, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const loaded = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const [kept, setKept] = useState(NONE_KEPT);
  const [{ keep, discard }] = useState(() => keeping(edits, setKept));
  const file = useMemo(() => loaded && { ...loaded, document: kept.arriving.reduce(withText, loaded.document) }, [loaded, kept.arriving]);
  const [working, setWorking] = useState<Working>({ selected: [] });
  const [selectionBefore] = useState(fallbacks);
  const [refused, setRefused] = useState<typeof NOT_CHANGED>();
  const [menu, setMenu] = useState<{ ids: string[]; x: number; y: number }>();
  const [deletingId, setDeleting] = useState<string>();
  const [opened, setOpened] = useState<string[]>([]);
  const middle = useRef<() => Point | undefined>(null);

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
  const setChosen = (chosen?: Tool) => setWorking((now) => ({ ...now, chosen }));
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
    onRefused(edits.confirmThenEdit(send), (error) =>
      flushSync(() => setRefused(error instanceof Unfit ? { ...failure, reason: error.message } : failure)),
    );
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
  const take = (received: string, send: (revision: number, seen: Seen[]) => Promise<number>) => {
    change(async (revision) => {
      const taken = await takeImages(fileId, received);
      const { seen, refused } = await lookAt(taken.images ?? [], (image) => sizeSeen(sourceOf(fileId, image)));
      const all = [...(taken.refused ?? []), ...refused];
      if (all.length > 0) setRefused(notTaken(all));
      return seen.length > 0 ? send(revision, seen) : revision;
    }).catch(ignore);
  };
  const placeDropped = (received: string, spot: Spot) =>
    take(received, async (revision, seen) => {
      const { placed, revision: next } = await placeImages(fileId, revision, seen, spot);
      if (placed) setWorking((now) => placedOn(now, spot, placed));
      return next;
    });
  const placeChosen = async () => {
    const received = await chooseImage();
    const seen = middle.current?.();
    if (received && file && page && seen) placeDropped(received, spotOfTool(file.document, page, pieces, selected, seen));
  };
  const replace = async (image: string) => {
    const received = await chooseImage();
    if (received) take(received, (revision, [seen]) => replaceImage(fileId, revision, seen!, image));
  };
  const open = (id: string) => void edits.confirm().then(() => setOpened((opened) => openPage(opened, id)), ignore);
  const changePages = (send: (revision: number) => Promise<number>) => change(send).catch(ignore);
  const addPage = (create: (revision: number, id: string) => Promise<number>) => {
    const id = crypto.randomUUID();
    changePages((revision) => create(revision, id));
    open(id);
  };
  const leave = () => {
    if (isTyping(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  const changeEach = (changes: Changes) =>
    change(async (revision) => {
      if (!touchesText(file!.document, changes)) return changeElements(fileId, revision, changes);
      return saveChanges(await loadEngine(), source.load, changes, (revision, changes) => changeElements(fileId, revision, changes));
    });
  const write = (writing: Writing) =>
    keep(writing, () =>
      change(async () =>
        saveWriting(await loadEngine(), source.load, writing, {
          create: (revision, text) => createText(fileId, revision, text),
          change: (revision, changes) => changeElements(fileId, revision, changes),
          remove: (revision, ids) => deleteElements(fileId, revision, ids),
        }),
      ),
    );
  const writeInPanel = (id: string, text: string) => {
    const writing = rewrite(file!.document, page!, pieces.find(({ node }) => node.id === id)!.node);
    if (writing) write({ ...writing, text });
  };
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
  const editSelected = (command: string | undefined) => {
    if (!file || covered || refused) return false;
    const chosenCommand = elementCommand(command, document.activeElement);
    const ids = targetsOf(file.document, pieces, selected);
    if (!chosenCommand || ids.length === 0) return false;
    act(chosenCommand, ids);
    return true;
  };

  useEffect(
    () =>
      whenLeaving(() => {
        leave();
        return edits.finish();
      }),
    [whenLeaving, edits],
  );

  useEffect(() => {
    if (loaded) edits.shown(loaded.revision);
  }, [edits, loaded]);

  const asking = !!deleting;
  useEffect(() => {
    onAsking(asking);
    return () => onAsking(false);
  }, [onAsking, asking]);

  useEffect(() =>
    onCommand((command) => {
      if (command === "confirm" || command === "saveAs") {
        leave();
        edits.confirm().catch(ignore);
      }
      if (command === "save" && !covered) {
        leave();
        edits.save(() => saveFile(fileId)).catch(ignore);
      }
      editSelected(command);
      if (!file || undoTarget(command, document.activeElement, covered || !!refused) !== "file") return;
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
        <ToolBar tool={tool} onChoose={setChosen} onImage={() => placeChosen().catch(ignore)} />
        <div className="side">{access}</div>
      </header>
      <div className="workspace">
        <div className="left-column">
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
          <hr />
          <LayerList layers={layers} selected={selected} covered={covered || !!refused} onSelect={setSelected} onMenu={openMenu} onPlace={placeLayers} onFix={(id, fix) => act(fix, [id])} />
        </div>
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
              middle={middle}
              onPlace={place}
              onSelect={setSelected}
              onMove={move}
              onChange={changeEach}
              onImages={placeDropped}
              onWriting={(id) => {
                setChosen(undefined);
                setSelected([id]);
              }}
              arriving={kept.arriving}
              onWrite={write}
              onMenu={openMenu}
            />
          )}
        </main>
        <DesignPanel
          chosen={chosenElements}
          movable={outermost(pieces, selected).length}
          edits={edits}
          onChange={(changes) => changeEach(reshaped(file!.document, pieces, changes))}
          onArrange={arrange}
          onReplace={(image) => replace(image).catch(ignore)}
          onText={writeInPanel}
        />
      </div>
      {menu && actions.length > 0 && (
        <LayerMenu {...menu} actions={actions} onAct={(action) => act(action, menu.ids.filter((id) => layers.has(id)))} onClose={() => setMenu(undefined)} />
      )}
      {deleting && (
        <ConfirmDialog
          {...deletion("ページ", deleting.name)}
          run={() => changePages((revision) => deletePage(fileId, revision, deleting.id))}
          onClose={() => setDeleting(undefined)}
        />
      )}
      {refused && (
        <FailureDialog
          {...refused}
          reason={kept.refused.length > 0 ? TYPED : refused.reason}
          typed={kept.refused.map(({ text }) => text)}
          onClose={() => {
            setRefused(undefined);
            discard();
          }}
        />
      )}
    </>
  );
}
