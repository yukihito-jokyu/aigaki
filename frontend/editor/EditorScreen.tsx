import { Activity, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog, FailureDialog, type Naming, renaming } from "../files/Dialogs.tsx";
import { deletion } from "../files/library.ts";
import type { Contents } from "../render/document.ts";
import { sizeSeen, sourceOf } from "../render/images.ts";
import { type LaidOut, laidOut, laidOutWithFonts, laidRects, needsLayout } from "../render/layout.ts";
import { loadEngine, missingFonts } from "../render/load.ts";
import type { Engine } from "../render/paragraph.ts";
import { originalOf } from "../render/scene.ts";
import { commandOfKey, elementCommand, leaveDraft, leavesPen, toolCommand, undoTarget } from "../sync/commands.ts";
import {
  changeElements,
  chooseImage,
  createElement,
  createPage,
  createText,
  deleteComponent,
  deleteElements,
  deletePage,
  detachInstances,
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
  registerComponent,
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
import { editing, onLatest, onRefused, type Sent, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { ComponentList } from "./panels/ComponentList.tsx";
import { componentsOf, erasing, losesTexts, LosesTexts, lostTexts, ownSizes, placesIn, removing, textsOf } from "./panels/components.ts";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import { LayerList } from "./panels/LayerList.tsx";
import { LayerMenu } from "./panels/LayerMenu.tsx";
import { type Action, actionsOf, detachable, type Drop, editable, layersOf, menuTargets, regrouped, shiftsInto, targetsIn, ungrouped } from "./panels/layers.ts";
import { MissingFonts } from "./panels/MissingFonts.tsx";
import { OriginalBar } from "./panels/OriginalBar.tsx";
import { PageList } from "./panels/PageList.tsx";
import { openChanged, openPage, shownPage, withoutOriginals, withShownPage } from "./panels/pages.ts";
import { refusalOf } from "./panels/sizing.ts";
import type { Arrangement } from "./tools/alignment.ts";
import { fallbacks, numbered, pageOf, placedOn, type Tool, toolOf, withTool, type Working, workingOn } from "./tools/frames.ts";
import { arranged, positioned, reshaped } from "./tools/gestures.ts";
import { checkingOnce, placesOf, type Replacing, saveReplaced } from "./tools/missing.ts";
import { commanded, isStarting, leaving, type Pen, pointKept, savePath, startOrder, type Step, type Target, targetOf } from "./tools/pen.ts";
import { lookAt, notTaken, type Seen, type Spot, spotOfTool } from "./tools/pictures.ts";
import { type Chosen, chosenOf, outermost, piecesOf, type Point } from "./tools/selection.ts";
import { type Drawn, nameOfNew, saveDrawn } from "./tools/shapes.ts";
import { type Changes, keeping, NONE_KEPT, rewrite, saveChanges, save as saveWriting, touchesText, Unfit, withText, type Writing } from "./tools/texts.ts";
import { ToolBar } from "./tools/ToolBar.tsx";
import { arrangedInVain, type Stuck } from "./tools/unmovable.ts";

const ignore = () => {};

const BESIDE = 16;

const NO_PEN: Pen = {};

const NOT_CHANGED = { title: "変更できませんでした", reason: "もう一度試してください。" };
const NOT_PLACED = { title: "置けませんでした", reason: "共通部品の中には、共通部品を置けません。" };
const TYPED = "打った文字は、まだファイルに入っていません。閉じる前にコピーできます。";
const NOT_DELETED = {
  title: "削除できませんでした",
  reason: "ほかの要素の移動先になっているか、中にロックした要素があります。",
};
const NOT_REMOVED = { title: "原本を削除できませんでした", reason: "もう一度試してください。" };
const NOT_UNGROUPED = { title: "グループを解除できませんでした", reason: "中にロックした要素があります。" };

type EditorScreenProps = {
  fileId: string;
  save?: Save;
  covered: boolean;
  missing: string[];
  waiting: boolean;
  onMissing: (fonts: string[]) => void;
  access: ReactNode;
  onNaming: (naming: Naming) => void;
  onAsking: (asking: boolean) => void;
  onFailure: () => void;
  whenLeaving: (confirm: () => Promise<void>) => () => void;
  onBack: () => void;
};

export function EditorScreen({ fileId, save, covered, missing, waiting, onMissing, access, onNaming, onAsking, onFailure, whenLeaving, onBack }: EditorScreenProps) {
  const source = useMemo(() => oneFile(fileId), [fileId]);
  const latest = useLatest(source);
  const loaded = latest.status === "loading" ? undefined : latest.value;
  const [edits] = useState(() => editing(setDraft));
  const panel = useRef<(drawn: Chosen[]) => void>(null);
  const [kept, setKept] = useState(NONE_KEPT);
  const [{ keep, discard }] = useState(() => keeping(edits, setKept));
  const [engine, setEngine] = useState<Engine>();
  const file = useMemo(() => loaded && { ...loaded, document: laidOut(kept.arriving.reduce(withText, loaded.document), engine) }, [loaded, kept.arriving, engine]);
  const [working, setWorking] = useState<Working>({ selected: [] });
  const [selectionBefore] = useState(fallbacks);
  const [check] = useState(() => checkingOnce(missingFonts, onMissing));
  const [refused, setRefused] = useState<typeof NOT_CHANGED | LosesTexts>();
  const [menu, setMenu] = useState<{ ids: string[]; x: number; y: number }>();
  const [deletingId, setDeleting] = useState<string>();
  const [opened, setOpened] = useState<string[]>([]);
  const drawnPath = useRef<() => Target | undefined>(null);
  const [starts] = useState(startOrder);
  const middle = useRef<() => Point | undefined>(null);
  const seeing = useRef<(ids: string[]) => void>(null);
  const dropping = useRef<(component: string, at: { clientX: number; clientY: number }) => void>(null);
  const [listing, setListing] = useState<"layers" | "components">("layers");

  const pages = file?.document.pages ?? [];
  const known = withShownPage(opened, pages);
  if (known !== opened) setOpened(known);
  const page = shownPage(known, pages);
  const listed = withoutOriginals(pages);
  const home = shownPage(known, listed) ?? listed[0];
  const deleting = pages.find(({ id }) => id === deletingId);
  if (deletingId && !deleting) setDeleting(undefined);
  const places = deleting?.component === undefined ? undefined : placesIn(file!.document, deleting.component);
  const removal = places && removing(deleting!.name, places);
  const lost = loaded && refused instanceof LosesTexts ? lostTexts(loaded.document, refused.component, refused.ids) : undefined;
  if (lost?.length === 0) setRefused(undefined);
  const { selected, chosen, stuck } = workingOn(working, page?.id);
  if (working.page !== page?.id) setWorking(workingOn(working, page?.id));
  const setSelected = (next: string[] | ((now: string[]) => string[])) =>
    setWorking((now) => ({ ...now, selected: typeof next === "function" ? next(now.selected) : next, pen: undefined, stuck: undefined }));
  const setStuck = (stuck?: Stuck) => setWorking((now) => ({ ...now, stuck }));
  const setChosen = (chosen?: Tool) => setWorking((now) => withTool(now, chosen));
  const tool = toolOf(chosen, page);
  const pen = tool === "pen" || tool === "pencil" ? (working.pen ?? NO_PEN) : undefined;
  const pieces = useMemo(() => (file ? piecesOf(file.document, page) : []), [file, page]);
  const layers = useMemo(() => (file ? layersOf(file.document, page) : new Map()), [file, page]);
  const actions = menu ? actionsOf(layers, menu.ids, page?.component !== undefined) : [];
  if (menu && actions.length === 0) setMenu(undefined);
  const [shown, setShown] = useState(layers);
  if (shown !== layers) {
    setShown(layers);
    setWorking((now) => ({ ...now, selected: regrouped(shown, layers, now.selected) }));
  }
  const path = file && pen && tool === "pen" && targetOf(file.document, pieces, selected, pen);
  const unusable = file && missing.length > 0 ? placesOf(file.document, missing) : [];
  const chosenElements = file ? chosenOf(file.document, page, pieces, selected) : [];
  const instances = detachable(layers, selected);
  const [root, ...others] = new Set(instances.map((id) => originalOf(file!.document, layers.get(id)!.element.instance!)));
  const original = others.length === 0 && file ? pageOf(file.document, root) : undefined;
  const ownTexts = file && selected.length === 1 && instances.length === 1 ? { id: instances[0]!, texts: textsOf(file.document, instances[0]!) } : undefined;
  const components = useMemo(() => (file ? componentsOf(file.document) : []), [file]);
  const editingOriginal = components.find(({ original }) => original === page?.id);

  const change = (send: (revision: number) => Promise<number>, failure = NOT_CHANGED) => {
    setStuck(undefined);
    return onRefused(edits.confirmThenEdit(send), (error) => {
      if (error instanceof LosesTexts) return edits.whenShown(error.revision, () => setRefused((now) => (now && !(now instanceof LosesTexts) ? now : error)));
      const refusal = error instanceof Unfit ? { ...failure, reason: error.message } : failure;
      flushSync(() => setRefused(file ? refusalOf(refusal, error, file.document) : refusal));
    });
  };
  const lay = async (document: Contents) => (needsLayout(document) ? laidOutWithFonts(await loadEngine(), document) : laidOut(document));
  const loadedAt = async (revision: number) => (loaded!.revision === revision ? loaded! : source.load());
  const laidAt = async (revision: number) => {
    const { document } = await loadedAt(revision);
    return laidRects(document, await lay(document));
  };
  const onLaid = (send: (now: { document: LaidOut; revision: number }, rects: ReturnType<typeof laidRects>) => Promise<number>) =>
    onLatest(source.load, async ({ document, revision }) => {
      const laid = await lay(document);
      return send({ document: laid, revision }, laidRects(document, laid));
    });
  const place = (drawn: Drawn & { id: string }) => {
    const placed = [drawn.id];
    setWorking((now) => ({ page: now.page, selected: placed }));
    return onRefused(
      change(
        (revision) => createElement(fileId, revision, { ...drawn, page: page!.id, name: nameOfNew(file!.document, page!, drawn) }),
        drawn.instance && editingOriginal ? NOT_PLACED : NOT_CHANGED,
      ),
      () => setSelected(selectionBefore(placed, selected)),
    );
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
      const { placed, revision: next } = await placeImages(fileId, revision, seen, spot, await laidAt(revision));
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
  const open = (id: string) => void edits.turnPage().then(() => setOpened((opened) => openPage(opened, id)), ignore);
  const changePages = (send: (revision: number) => Promise<number>) => change(send).catch(ignore);
  const addPage = (create: (revision: number, id: string) => Promise<number>) => {
    const id = crypto.randomUUID();
    changePages((revision) => create(revision, id));
    open(id);
  };
  const leave = () => leaveDraft(document.activeElement as HTMLElement | null);
  const sendChanges = async (revision: number, changes: Changes) => changeElements(fileId, revision, changes, await laidAt(revision));
  const sendDeletion = async (revision: number, ids: string[], component = page?.component, seen?: string) => {
    const now = await loadedAt(revision);
    const withTexts = losesTexts(now, component, ids, seen);
    return deleteElements(fileId, revision, ids, laidRects(now.document, await lay(now.document)), withTexts);
  };
  const replaceFonts = async (fonts: Replacing) => {
    await edits.confirmThenEdit(async () => saveReplaced(await loadEngine(), source.load, fonts, sendChanges));
    onMissing([]);
  };
  const changeEach = (changes: Changes) =>
    change(async (revision) => {
      if (!touchesText(file!.document, changes)) return sendChanges(revision, changes);
      return saveChanges(await loadEngine(), source.load, () => changes, sendChanges);
    });
  const write = (writing: Writing) =>
    keep(writing, () =>
      change(async () =>
        saveWriting(await loadEngine(), source.load, writing, {
          create: (revision, text) => createText(fileId, revision, text),
          change: sendChanges,
          remove: sendDeletion,
        }),
      ),
    );
  const writeInPanel = (id: string, text: string) => {
    const writing = rewrite(file!.document, page!, pieces.find(({ node }) => node.id === id)!.node);
    if (writing) write({ ...writing, text });
  };
  const draw = ({ pen: next, selected: ids, create, edit }: Step): Sent | undefined => {
    setWorking((now) => ({ ...now, ...(next && { pen: next }), ...(ids && { selected: ids }) }));
    if (next?.drawing && next.drawing.id !== pen?.drawing?.id) {
      edits.edit(async (revision) => {
        starts.placed(revision);
        return revision;
      });
    }
    if (create) return change(onLatest(source.load, saveDrawn(page!, create, (revision, element) => createElement(fileId, revision, element))));
    if (!edit) return undefined;
    const send = onLaid((now, rects) =>
      savePath(selected[0]!, edit, {
        change: (revision, changes) => changeElements(fileId, revision, changes, rects),
        remove: (revision, ids) => deleteElements(fileId, revision, ids, rects, false),
      })(now),
    );
    return change(send);
  };
  const move = (ids: string[], dx: number, dy: number, into: { [id: string]: string }) =>
    change(async (revision) => moveElements(fileId, revision, ids, dx, dy, into, await laidAt(revision)));
  const duplicate = (ids: string[]) => {
    const as = Object.fromEntries(ids.map((id) => [id, crypto.randomUUID() as string]));
    const copies = Object.values(as);
    const giveUp = () => setSelected(selectionBefore(copies, selected));
    flushSync(() => setSelected(copies));
    change(whenUnchanged((revision) => duplicateElements(fileId, revision, as, BESIDE, BESIDE), giveUp)).catch(giveUp);
  };
  const arrange = (arrangement: Arrangement) => {
    const send = onLaid(({ document, revision }, rects) => {
      const now = piecesOf(document, pageOf(document, page?.id));
      return changeElements(fileId, revision, arranged(document, now, selected, arrangement), rects);
    });
    change(send).catch(ignore);
    setStuck({ ids: arrangedInVain(file!.document, pieces, selected) });
  };
  const position = (changes: Changes) =>
    change(onLaid(({ document, revision }, rects) => changeElements(fileId, revision, positioned(document, page?.id, changes), rects)));
  const remove = (ids: string[]) => {
    change((revision) => sendDeletion(revision, ids), NOT_DELETED).catch(ignore);
  };
  const seePlaces = async (places: ReturnType<typeof placesIn>) => {
    await edits.turnPage();
    const next = openChanged(known, places.map(({ id }) => id));
    const { ids } = places.find(({ id }) => id === next[0])!;
    flushSync(() => {
      setOpened(next);
      setListing("layers");
    });
    setSelected(ids);
    seeing.current?.(ids);
  };
  const group = (ids: string[]) => {
    const as = crypto.randomUUID();
    const grouped = [as];
    const name = numbered("グループ", [...layers.values()].map(({ element }) => element.name));
    const giveUp = () => setSelected(selectionBefore(grouped, selected));
    flushSync(() => setSelected(grouped));
    change(whenUnchanged(async (revision) => groupElements(fileId, revision, ids, as, name, await laidAt(revision)), giveUp)).catch(giveUp);
  };
  const ungroup = (ids: string[]) => {
    const inside = ungrouped(layers, ids);
    setSelected(inside);
    change(async (revision) => ungroupElements(fileId, revision, ids, await laidAt(revision)), NOT_UNGROUPED).catch(() => setSelected(selectionBefore(inside, selected)));
  };
  const placeLayers = (ids: string[], { parent, before }: Drop) => {
    const moving = editable(layers, ids);
    const by = shiftsInto(layers, pieces, moving, { parent, before });
    change(async (revision) => placeElements(fileId, revision, moving, { page: page!.id, parent, before }, by, await laidAt(revision))).catch(ignore);
  };
  const act = (action: Action, ids: string[]) => {
    const send = (edit: (revision: number) => Promise<number>) => void change(edit).catch(ignore);
    switch (action) {
      case "rename": {
        const { id, element } = layers.get(ids[0]!)!;
        return onNaming(
          renaming(element.name, (name) => edits.confirmThenEdit((revision) => changeElements(fileId, revision, { [id]: { name } }, null))),
        );
      }
      case "duplicate":
        return duplicate(ids);
      case "group":
        return group(ids);
      case "ungroup":
        return ungroup(ids);
      case "register":
        return onNaming({
          title: "共通部品に登録",
          action: "登録",
          name: layers.get(ids[0]!)!.element.name,
          failed: "登録できませんでした。",
          save: (name) => edits.confirmThenEdit((revision) => registerComponent(fileId, revision, ids[0]!, crypto.randomUUID(), crypto.randomUUID(), name)),
        });
      case "detach":
        return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));
      case "forward":
      case "backward":
        return send((revision) => stepElements(fileId, revision, ids, action === "forward"));
      case "hide":
      case "show":
        return send(async (revision) => hideElements(fileId, revision, ids, action === "hide", await laidAt(revision)));
      case "lock":
      case "unlock":
        return send((revision) => lockElements(fileId, revision, ids, action === "lock"));
      case "delete":
        return remove(ids);
    }
  };
  const openMenu = (ids: string[], x: number, y: number) => {
    if (editable(layers, ids).length > 0) setSelected(ids);
    setMenu({ ids: menuTargets(layers, ids), x, y });
  };
  const editSelected = (command: string | undefined) => {
    if (!file) return false;
    const chosenCommand = elementCommand(command, document);
    const step = commanded(chosenCommand, drawnPath.current?.(), pen);
    if (step) {
      draw(step)?.catch(ignore);
      return true;
    }
    const ids = targetsIn(layers, selected);
    if (!chosenCommand || ids.length === 0) return false;
    act(chosenCommand, ids);
    return true;
  };

  const leavePen = () => {
    const step = leaving(drawnPath.current?.());
    if (step) draw(step)?.catch(ignore);
    else setChosen("select");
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

  useEffect(() => check(file?.document, missing), [check, file, missing]);
  useEffect(() => edits.noticing(!!refused), [edits, refused]);

  const asking = !!deleting || !!refused;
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
      if (command === "save" && (!covered || refused)) {
        leave();
        edits.save(() => saveFile(fileId)).catch(ignore);
      }
      editSelected(command);
      if (!file || undoTarget(command, document.activeElement, covered || !!refused) !== "file") return;
      setStuck(undefined);
      const step = async (revision: number) => {
        if (command === "undo" && pen && starts.isLast(pen, revision)) {
          setSelected([]);
          return revision;
        }
        const next = await (command === "undo" ? undo : redo)(fileId, revision);
        edits.whenShown(next.revision, () => setOpened((now) => openChanged(now, next.changed ?? [])));
        if (command === "undo") starts.undone(revision, next.revision);
        if (pen?.point) source.load().then(({ document }) => setWorking((now) => ({ ...now, pen: now.pen && pointKept(document, now.selected, now.pen) })), ignore);
        return next.revision;
      };
      edits.step(step).catch(ignore);
    }),
  );

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const command = commandOfKey(event);
      const drawing = file && toolCommand(command, document);
      if (drawing) setChosen(drawing);
      const left = pen && !covered && !refused && leavesPen(event, document.activeElement, !!document.querySelector(".menu"));
      if (left) leavePen();
      if (drawing || left || editSelected(command)) event.preventDefault();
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
            pages={listed}
            shown={home}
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
          <div className="sidebar layers">
            <div className="segments" role="group" aria-label="一覧の種類">
              <button type="button" aria-pressed={listing === "layers"} onClick={() => setListing("layers")}>
                レイヤー
              </button>
              <button type="button" aria-pressed={listing === "components"} onClick={() => setListing("components")}>
                部品
              </button>
            </div>
            <Activity mode={listing === "layers" ? "visible" : "hidden"}>
              <LayerList layers={layers} selected={selected} covered={covered || !!refused} onSelect={setSelected} onMenu={openMenu} onPlace={placeLayers} onFix={(id, fix) => act(fix, [id])} />
            </Activity>
            {listing === "components" && (
              <ComponentList components={components} shown={page?.id} covered={covered || !!refused} onOpen={open} onDrop={(id, at) => dropping.current?.(id, at)} />
            )}
          </div>
        </div>
        <main className="editor" aria-label="キャンバス">
          {editingOriginal && <OriginalBar {...editingOriginal} onDone={() => open(home!.id)} />}
          {latest.status === "failed" && (
            <RefreshFailed message="最新の内容を読み込めませんでした。" onRetry={latest.retry} />
          )}
          {file && (
            <Canvas
              snapshot={file}
              engine={engine}
              onEngine={setEngine}
              page={page?.id}
              covered={covered || !!refused}
              tool={tool}
              selected={selected}
              edits={edits}
              drawnPath={drawnPath}
              pen={pen}
              middle={middle}
              seeing={seeing}
              dropping={dropping}
              onPlace={place}
              onStep={draw}
              onEdit={(id) => {
                setChosen("pen");
                setSelected([id]);
              }}
              onSelect={setSelected}
              onMove={move}
              onFollow={(drawn) => panel.current?.(drawn)}
              onChange={changeEach}
              onImages={placeDropped}
              onWriting={(id) => {
                setChosen(undefined);
                setSelected([id]);
              }}
              arriving={kept.arriving}
              onWrite={write}
              onMenu={openMenu}
              stuck={stuck}
              onStuck={setStuck}
              onFree={(frame) => changeEach({ [frame]: { noLayout: true } }).catch(ignore)}
            />
          )}
        </main>
        <DesignPanel
          ref={panel}
          chosen={chosenElements}
          units={outermost(pieces, selected).length}
          edits={edits}
          onChange={(changes) => changeEach(reshaped(file!.document, pieces, changes))}
          onPosition={position}
          onArrange={arrange}
          onReplace={(image) => replace(image).catch(ignore)}
          onText={writeInPanel}
          path={path && !isStarting(path) ? { target: path, pen } : undefined}
          onStep={draw}
          onDone={() => setChosen("select")}
          original={original && { name: original.name, onEdit: () => open(original.id) }}
          ownTexts={ownTexts && { ...ownTexts, onText: (role, text) => changeEach({ [ownTexts.id]: { texts: { [role]: text } } }) }}
          onDetach={instances.length > 0 ? () => (leave(), act("detach", instances)) : undefined}
          onRemove={editingOriginal && (() => (leave(), setDeleting(editingOriginal.original)))}
        />
      </div>
      {menu && actions.length > 0 && (
        <LayerMenu {...menu} actions={actions} onAct={(action) => act(action, menu.ids.filter((id) => layers.has(id)))} onClose={() => setMenu(undefined)} />
      )}
      {removal && (
        <ConfirmDialog
          key={JSON.stringify(removal)}
          arrived
          {...removal}
          run={() => (places!.length > 0 ? seePlaces(places!) : change((revision) => deleteComponent(fileId, revision, deleting!.component!), NOT_REMOVED)).catch(ignore)}
          onClose={() => setDeleting(undefined)}
        />
      )}
      {deleting && !removal && (
        <ConfirmDialog
          {...deletion("ページ", deleting.name)}
          run={() => changePages((revision) => deletePage(fileId, revision, deleting.id))}
          onClose={() => setDeleting(undefined)}
        />
      )}
      {unusable.length > 0 && (
        <MissingFonts missing={unusable} waiting={waiting || !!refused} onContinue={() => onMissing([])} onReplace={replaceFonts} />
      )}
      {lost && refused instanceof LosesTexts && (
        <ConfirmDialog
          key={JSON.stringify(lost)}
          arrived
          {...erasing(lost)}
          run={() => change(onLatest(source.load, ({ revision }) => sendDeletion(revision, refused.ids, refused.component, JSON.stringify(lost))), NOT_DELETED).catch(ignore)}
          onClose={() => setRefused((now) => (now === refused ? undefined : now))}
        />
      )}
      {refused && !(refused instanceof LosesTexts) && (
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
