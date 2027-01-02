import { Activity, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog, type Failure, FailureDialog, type Naming, renaming, type Rows } from "../files/Dialogs.tsx";
import { deletion } from "../files/library.ts";
import { PreviewScreen } from "../preview/PreviewScreen.tsx";
import { startOf } from "../preview/screens.ts";
import type { Combining } from "../render/combine.ts";
import type { Color, Contents, Page } from "../render/document.ts";
import { sizeSeen, sourceOf } from "../render/images.ts";
import { foreseen, type LaidOut, laidOut, laidOutWithFonts, laidRects, needsLayout, partRects, staysFrom } from "../render/layout.ts";
import { loadEngine, missingFonts } from "../render/load.ts";
import type { Engine } from "../render/paragraph.ts";
import { originalOf } from "../render/scene.ts";
import { commandOfKey, dropSelectedText, elementCommand, leaveDraft, leavesPen, toolCommand, undoTarget } from "../sync/commands.ts";
import {
  addVariant,
  changeElements,
  changeFileMode,
  changePageMode,
  changeVariable,
  chooseImage,
  copyElements,
  createElement,
  createPage,
  createText,
  createVariable,
  deleteElements,
  deletePage,
  deleteVariable,
  detachInstances,
  duplicateElements,
  duplicatePage,
  groupElements,
  hideElements,
  lockElements,
  moveElements,
  movePage,
  nameVariants,
  oneFile,
  onCommand,
  pasteElements,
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
  combineElements,
  separateElement,
} from "../sync/documents.ts";
import { editing, onLatest, onRefused, type Queued, queuedLoad, type QueuedRevision, type Send, type Sent, whenUnchanged } from "../sync/editing.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { type Save, saveLabel } from "../sync/saves.ts";
import { useLatest } from "../sync/useLatest.ts";
import { Canvas } from "./canvas/Canvas.tsx";
import { ComponentList } from "./panels/ComponentList.tsx";
import { componentsOf, editedIn, erasing, linksLost, Loses, type Losses, lossesOf, originalInUse, ownSizes, type Places, textInUse, textsOf } from "./panels/components.ts";
import { DesignPanel } from "./panels/DesignPanel.tsx";
import { LayerList } from "./panels/LayerList.tsx";
import { LayerMenu } from "./panels/LayerMenu.tsx";
import { type Action, actionsOf, detachable, type Drop, editable, forgetArrived, layersOf, marked, menuTargets, regrouped, shiftsInto, targetsIn, ungrouped } from "./panels/layers.ts";
import { MissingFonts } from "./panels/MissingFonts.tsx";
import { PageList } from "./panels/PageList.tsx";
import { openChanged, openPage, shownPage, withShownPage } from "./panels/pages.ts";
import { screensFor } from "./panels/prototype.ts";
import { PrototypeFields } from "./panels/PrototypeFields.tsx";
import { refusalOf } from "./panels/sizing.ts";
import { hexOf } from "./panels/values.ts";
import { VariableFields } from "./panels/VariableFields.tsx";
import { VariableList } from "./panels/VariableList.tsx";
import { axesOf, choicesOf, chosenFor, hoveredFor, hoversOf, type Names, newChoice, withAxis, withAxisNamed, withOptionNamed } from "./panels/variants.ts";
import { type Asking, assignAll, type Bindable, deletingVariable, newVariable, pressedIn, shownIn, usesOf, type Variables, variablesOf } from "./panels/variables.ts";
import type { Arrangement } from "./tools/alignment.ts";
import { sendCombined } from "./tools/combining.ts";
import { fallbacks, numbered, pageOf, placedOn, type Tool, toolOf, withTool, type Working, workingOn } from "./tools/frames.ts";
import { arranged, newParents, positioned, reshaped } from "./tools/gestures.ts";
import { checkingOnce, placesOf, type Replacing, saveReplaced } from "./tools/missing.ts";
import { commanded, isStarting, leaving, type Pen, pointKept, savePath, startOrder, type Step, type Target, targetOf } from "./tools/pen.ts";
import { lookAt, notTaken, type Seen, type Spot, spotOfTool } from "./tools/pictures.ts";
import { type Chosen, chosenOf, outermost, piecesOf, type Point } from "./tools/selection.ts";
import { besideGroup, type Drawn, nameOfNew, saveDrawn } from "./tools/shapes.ts";
import { type Changes, fitVariable, keeping, NONE_KEPT, rewrite, saveChanges, save as saveWriting, touchesText, Unfit, withText, type Writing } from "./tools/texts.ts";
import { ToolBar } from "./tools/ToolBar.tsx";
import { arrangedInVain, type Stuck } from "./tools/unmovable.ts";

const ignore = () => {};

const BESIDE = 16;

const NO_PEN: Pen = {};
const NO_VARIABLES: Variables = { colors: [], numbers: [] };

type Refusal = Failure & { places?: Places };

const NOT_CHANGED: Refusal = { title: "変更できませんでした", reason: "もう一度試してください。" };
const NOT_COPIED = { ...NOT_CHANGED, title: "コピーできませんでした" };
const TYPED = "打った文字は、まだファイルに入っていません。閉じる前にコピーできます。";
const NOT_DELETED = {
  title: "削除できませんでした",
  reason: "中にロックした要素があります。",
};
const PAGE_NOT_DELETED = { ...NOT_CHANGED, title: "削除できませんでした" };
const NOT_COMBINED = { ...NOT_CHANGED, title: "形を合わせられませんでした" };
const NOT_SEPARATED = { ...NOT_CHANGED, title: "元の2つに戻せませんでした" };
const NOT_UNGROUPED = { title: "グループを解除できませんでした", reason: "中にロックした要素があります。" };

type EditorScreenProps = {
  fileId: string;
  firstPage?: string;
  pageSeen: RefObject<string | undefined>;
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

export function EditorScreen({ fileId, firstPage, pageSeen, save, covered, missing, waiting, onMissing, access, onNaming, onAsking, onFailure, whenLeaving, onBack }: EditorScreenProps) {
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
  const [refused, setRefused] = useState<Refusal | Loses>();
  const [menu, setMenu] = useState<{ ids: string[]; x: number; y: number }>();
  const [deletingId, setDeleting] = useState<string>();
  const [asked, setAsked] = useState<Asking>();
  const [opened, setOpened] = useState(firstPage ? [firstPage] : []);
  const drawnPath = useRef<() => Target | undefined>(null);
  const [starts] = useState(startOrder);
  const [made] = useState(() => new Map<string, string[]>());
  const middle = useRef<() => Point | undefined>(null);
  const reveal = useRef<(whole?: string) => void>(null);
  const copied = useRef<string[]>(null);
  const dropping = useRef<(component: string, at: { clientX: number; clientY: number }) => void>(null);
  const [listing, setListing] = useState<"layers" | "components" | "variables">("layers");
  const [pressedVariable, setPressedVariable] = useState<string>();
  const [prototyping, setPrototyping] = useState(false);
  const [playing, setPlaying] = useState<string>();

  const pages = file?.document.pages ?? [];
  const known = withShownPage(opened, pages);
  if (known !== opened) setOpened(known);
  const page = shownPage(known, pages);
  const deleting = pages.find(({ id }) => id === deletingId);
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
  const actions = menu ? actionsOf(layers, menu.ids) : [];
  if (menu && actions.length === 0) setMenu(undefined);
  const [shown, setShown] = useState({ page: page?.id, layers });
  if (shown.layers !== layers) {
    const next = { page: page?.id, layers };
    setShown(next);
    setWorking((now) => ({ ...now, selected: regrouped(shown, next, now.selected, made) }));
  }
  useEffect(() => forgetArrived(made, layers), [made, layers]);
  const path = file && pen && tool === "pen" && targetOf(file.document, pieces, selected, pen);
  const unusable = file && missing.length > 0 ? placesOf(file.document, missing) : [];
  const chosenElements = file ? chosenOf(file.document, page, pieces, selected) : [];
  const instances = detachable(layers, selected);
  const [root, ...others] = new Set(instances.map((id) => originalOf(file!.document, layers.get(id)!.element.instance!)));
  const ownTexts = file && selected.length === 1 && instances.length === 1 ? { id: instances[0]!, texts: textsOf(file.document, instances[0]!) } : undefined;
  const components = useMemo(() => (file ? componentsOf(file.document) : []), [file]);
  const component = others.length === 0 && components.find(({ originals }) => originals.some((one) => one.root === root));
  const original = component ? { name: component.name, onShow: () => showOriginal(root!) } : undefined;
  const variants = file && choicesOf(file.document, instances);
  const hovers = file && hoversOf(file.document, instances);
  const edited = editedIn(components, layers, marked(layers, selected));
  const named = chosenElements.length === 1 && chosenElements[0]!.id === edited?.root ? edited.root : undefined;
  const variables = useMemo(() => (file ? variablesOf(file.document, page) : NO_VARIABLES), [file, page]);
  const first = pieces.find(({ node }) => node.id === chosenElements[0]?.id);
  const offered = useMemo(() => (file ? variablesOf(file.document, page, first) : NO_VARIABLES), [file, page, first]);
  if (deletingId && !deleting) setDeleting(undefined);
  const unlinked = deleting ? linksLost(file!.document, deleting.children ?? []) : [];
  if (asked && ![...variables.colors, ...variables.numbers].some(({ id }) => id === asked.id)) setAsked(undefined);
  const startsFrom = file && page && startOf(file.document, page, selected[0]);
  const variable = listing === "variables" ? pressedIn(variables, pressedVariable, selected) : undefined;

  const change = (send: Send, failure = NOT_CHANGED) => {
    setStuck(undefined);
    return onRefused(edits.edit(send), (error) => {
      if (error instanceof Loses) return flushSync(() => setRefused((now) => now ?? error));
      const refusal = error instanceof Unfit ? { ...failure, reason: error.message } : failure;
      flushSync(() => setRefused(file ? refusalOf(refusal, error, file.document) : refusal));
    });
  };
  const closeRefusal = () => {
    setRefused(undefined);
    discard();
  };
  const lay = async (document: Contents) => {
    const engine = needsLayout(document) ? await loadEngine() : undefined;
    const laid = engine ? await laidOutWithFonts(engine, document) : laidOut(document);
    return { laid, rects: laidRects(document, laid), engine };
  };
  const laying = async (revision: number) => lay((loaded!.revision === revision ? loaded! : await source.load()).document);
  const laidAt = async (revision: number) => (await laying(revision)).rects;
  const boxesAt = async (revision: number) => {
    const { laid, rects } = await laying(revision);
    return { ...rects, ...partRects(laid) };
  };
  const onLaid = (send: (now: Queued<{ document: LaidOut }>, rects: ReturnType<typeof laidRects>, engine?: Engine) => Promise<number>) =>
    onLatest(source.load, async ({ document, revision }) => {
      const { laid, rects, engine } = await lay(document);
      return send({ document: laid, revision }, rects, engine);
    });
  const place = (drawn: Drawn & { id: string }) => {
    const placed = [drawn.id];
    setWorking((now) => ({ page: now.page, selected: placed }));
    return onRefused(
      change((revision) => createElement(fileId, revision, { ...drawn, page: page!.id, name: nameOfNew(file!.document, page!, drawn) })),
      () => setSelected(selectionBefore(placed, selected)),
    );
  };
  const take = (received: string, send: (revision: QueuedRevision, seen: Seen[]) => Promise<number>) => {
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
  const showIn = (id: string, ids: string[]) => {
    const layers = layersOf(file!.document, pageOf(file!.document, id));
    const fixed = ids.filter((id) => layers.get(id)?.fixed);
    const show = () => {
      flushSync(() => {
        setOpened((opened) => openPage(opened, id));
        setWorking({ page: id, selected: ids });
        if (fixed.length > 0) setListing("layers");
      });
      requestAnimationFrame(() => reveal.current?.(fixed.length === ids.length ? ids[0] : undefined));
    };
    edits.turnPage().then(show, ignore);
  };
  const showOriginal = (root: string) => showIn(pages.find((page) => layersOf(file!.document, page).has(root))!.id, [root]);
  const seePlaces = (places: Places) => {
    flushSync(closeRefusal);
    const last = known.find((id) => places.some(({ page }) => page.id === id));
    const { page, ids } = places.find(({ page }) => page.id === last) ?? places[0]!;
    showIn(page.id, ids);
  };
  const changePages = (send: Send, failure = NOT_CHANGED) => change(send, failure).catch(ignore);
  const addPage = (create: (revision: QueuedRevision, id: string) => Promise<number>) => {
    const id = crypto.randomUUID();
    changePages((revision) => create(revision, id));
    open(id);
  };
  const showVariable = (id: string) => {
    setSelected([]);
    setPressedVariable(id);
  };
  const addVariable = (kind: keyof Variables) => {
    const id = crypto.randomUUID();
    showVariable(id);
    change(onLatest(source.load, ({ document, revision }) => createVariable(fileId, revision, newVariable(document, id, kind), {}))).catch(ignore);
  };
  const editVariable = (id: string, to: Parameters<typeof changeVariable>[3]) =>
    change(
      onLaid(async ({ document, revision }) => {
        for (const number of Object.values(to.number ?? {})) await fitVariable(await loadEngine(), document, id, number);
        return changeVariable(fileId, revision, id, to);
      }),
    );
  const askDeletion = (id: string, seen?: Asking) =>
    change(onLaid(deletingVariable(id, seen, setAsked, (revision, uses) => deleteVariable(fileId, revision, id, uses)))).catch(ignore);
  const leave = () => leaveDraft(document.activeElement as HTMLElement | null);
  const play = (start: string) => {
    leave();
    edits.whenSettled(() => setPlaying(start)).catch(ignore);
  };
  const sendChanges = async (revision: QueuedRevision, changes: Changes) => {
    const { laid, rects, engine } = await laying(revision);
    return changeElements(fileId, revision, foreseen(laid, changes, engine), rects);
  };
  const sendDeletion = async (revision: QueuedRevision, ids: string[], seen?: Losses) => {
    const { laid, rects } = await laying(revision);
    const { texts, links } = lossesOf(laid, ids, seen);
    return deleteElements(fileId, revision, ids, rects, texts.length > 0, links.length > 0);
  };
  const replaceFonts = async (fonts: Replacing) => {
    await edits.edit(async (revision) => saveReplaced(await loadEngine(), queuedLoad(source.load, revision), fonts, sendChanges));
    onMissing([]);
  };
  const notMoved = (ids: string[]) => textInUse(file!.document, layers, ids) ?? NOT_CHANGED;
  const changeEach = (changes: Changes) =>
    change(async (revision) => {
      if (!touchesText(file!.document, changes)) return sendChanges(revision, changes);
      return saveChanges(await loadEngine(), queuedLoad(source.load, revision), () => changes, sendChanges);
    }, notMoved(Object.keys(newParents(changes))));
  const notDeleted = (ids: string[]) => originalInUse(file!.document, ids) ?? NOT_DELETED;
  const changeLatest = (changesOf: (now: Chosen[]) => Changes) =>
    change(async (revision) => {
      const changesIn = (document: LaidOut) => {
        const on = pageOf(document, page?.id);
        return changesOf(chosenOf(document, on, piecesOf(document, on), selected));
      };
      return saveChanges(await loadEngine(), queuedLoad(source.load, revision), changesIn, sendChanges);
    });
  const nameColor = (item: Bindable, color: Color) =>
    onNaming({
      title: "色を変数にする",
      action: "作る",
      name: newVariable(file!.document, "", "colors").name,
      failed: "変数を作れませんでした。",
      save: (name) => {
        const id = crypto.randomUUID();
        return edits.edit((revision) => createVariable(fileId, revision, { id, name, color }, assignAll(chosenElements, [item], id)));
      },
    });
  const write = (writing: Writing) =>
    keep(writing, () =>
      change(async (revision) =>
        saveWriting(await loadEngine(), queuedLoad(source.load, revision), writing, {
          create: (revision, text) => createText(fileId, revision, text),
          change: sendChanges,
          remove: sendDeletion,
        }),
      ),
    );
  const writeInPanel = (id: string, text: string) => {
    const writing = rewrite(file!.document, page!, pieces.find(({ node }) => node.id === id)!.node);
    return writing && write({ ...writing, text });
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
        remove: sendDeletion,
      })(now),
    );
    return change(send);
  };
  const move = (ids: string[], dx: number, dy: number, into: { [id: string]: string }) =>
    change(async (revision) => moveElements(fileId, revision, ids, dx, dy, into, await laidAt(revision)), notMoved(Object.keys(into)));
  const addCopies = (ids: string[], send: (revision: QueuedRevision, as: { [id: string]: string }) => Promise<number>) => {
    const as = Object.fromEntries(ids.map((id) => [id, crypto.randomUUID() as string]));
    const copies = Object.values(as);
    const giveUp = () => setSelected(selectionBefore(copies, selected));
    flushSync(() => setSelected(copies));
    change(whenUnchanged((revision) => send(revision, as), giveUp)).catch(giveUp);
  };
  const duplicate = (ids: string[]) => addCopies(ids, (revision, as) => duplicateElements(fileId, revision, as, BESIDE, BESIDE));
  const copy = (ids: string[]) => {
    copied.current = ids;
    const send: Send = async (revision) => {
      const remembered = await copyElements(fileId, revision, ids, await boxesAt(revision));
      if (copied.current === ids) copied.current = remembered;
      return revision;
    };
    change(send, NOT_COPIED).catch(() => (copied.current = null));
  };
  const paste = () => {
    if (!copied.current || !page) return false;
    const send = async (revision: QueuedRevision, as: { [id: string]: string }) => {
      const next = await pasteElements(fileId, revision, as, page.id, selected, BESIDE, await boxesAt(revision));
      if (next !== revision) edits.whenShown(next, () => reveal.current?.());
      return next;
    };
    addCopies(copied.current, send);
    return true;
  };
  const arrange = (arrangement: Arrangement) => {
    const send = onLaid(({ document, revision }, rects, engine) => {
      const now = piecesOf(document, pageOf(document, page?.id));
      return changeElements(fileId, revision, arranged(document, now, selected, arrangement, engine), rects);
    });
    change(send, notMoved(selected)).catch(ignore);
    setStuck({ ids: arrangedInVain(file!.document, pieces, selected) });
  };
  const position = (changes: Changes) =>
    change(onLaid(({ document, revision }, rects, engine) => changeElements(fileId, revision, positioned(document, page?.id, changes, engine), rects)), notMoved(Object.keys(changes)));
  const remove = (ids: string[], seen?: Losses) => {
    change((revision) => sendDeletion(revision, ids, seen), notDeleted(ids)).catch(ignore);
  };
  const erase = ({ ids, losses }: Loses) => {
    closeRefusal();
    remove(ids, losses);
  };
  const removePage = ({ id, children }: Page, seen: Rows) => {
    const send = onLatest(source.load, ({ document, revision }) => {
      const links = linksLost(document, pageOf(document, id)?.children ?? []);
      if (JSON.stringify(links) !== JSON.stringify(seen)) throw new Unfit("一緒に外れる動作が、いま変わったところです。もう一度試してください。");
      return deletePage(fileId, revision, id, links.length > 0);
    });
    return changePages(send, originalInUse(file!.document, children ?? []) ?? PAGE_NOT_DELETED);
  };
  const group = (ids: string[]) => {
    const as = crypto.randomUUID();
    const grouped = [as];
    made.set(as, ids);
    const name = numbered("グループ", [...layers.values()].map(({ element }) => element.name));
    const giveUp = () => setSelected(selectionBefore(grouped, selected));
    flushSync(() => setSelected(grouped));
    const send: Send = async (revision) => {
      const { laid, rects, engine } = await laying(revision);
      return groupElements(fileId, revision, ids, as, name, rects, staysFrom(laid, ids, engine));
    };
    change(whenUnchanged(send, giveUp), notMoved(ids)).catch(giveUp);
  };
  const ungroup = (ids: string[]) => {
    const others = ids.filter((id) => layers.get(id)?.original === undefined);
    if (others.length === 0) return;
    const inside = ungrouped(layers, ids, made);
    flushSync(() => setSelected(inside));
    change(async (revision) => ungroupElements(fileId, revision, others, await laidAt(revision)), NOT_UNGROUPED).catch(() => setSelected(selectionBefore(inside, selected)));
  };
  const combine = (how: Combining) => {
    const ids = chosenElements.map(({ id }) => id);
    const as = crypto.randomUUID();
    const placed = [as];
    const name = numbered("合わせた形", [...layers.values()].map(({ element }) => element.name));
    flushSync(() => setSelected(placed));
    const send = onLaid(({ document, revision }, rects) =>
      sendCombined(document, pageOf(document, page?.id), ids, how, loadEngine, (shape, staysFrom) => combineElements(fileId, revision, { ...shape, as, name }, rects, staysFrom)),
    );
    change(send, NOT_COMBINED).catch(() => setSelected(selectionBefore(placed, selected)));
  };
  const separate = (id: string) => {
    const [back, front] = [crypto.randomUUID(), crypto.randomUUID()];
    const placed = [back, front];
    flushSync(() => setSelected(placed));
    change(async (revision) => separateElement(fileId, revision, id, back, front, await laidAt(revision)), NOT_SEPARATED).catch(() => setSelected(selectionBefore(placed, selected)));
  };
  const placeLayers = (ids: string[], { parent, before }: Drop) => {
    const moving = editable(layers, ids);
    const by = shiftsInto(file!.document, page!, pieces, moving, { parent, before }, engine);
    change(async (revision) => placeElements(fileId, revision, moving, { page: page!.id, parent, before }, by, await laidAt(revision)), notMoved(moving)).catch(ignore);
  };
  const addOriginal = (beside: string, queue: (send: Send) => Sent, add: (now: Queued<{ document: LaidOut }>, root: string, at: Point) => Promise<number>) => {
    const root = crypto.randomUUID();
    const placed: string[] = [root];
    flushSync(() => setSelected(placed));
    const send = onLaid(async (now, _rects, engine) => {
      const next = await add(now, root, besideGroup(now.document, pageOf(now.document, page!.id)!, beside, engine));
      edits.whenShown(next, () => reveal.current?.(root));
      return next;
    });
    return onRefused(queue(send), () => setSelected(selectionBefore(placed, selected)));
  };
  const register = (id: string, name: string) => {
    const component = crypto.randomUUID();
    return addOriginal(id, edits.edit, ({ revision }, root, { x, y }) => registerComponent(fileId, revision, id, component, root, name, x, y));
  };
  const addVariantOf = (from: string, at: number) =>
    addOriginal(from, change, ({ document, revision }, root, { x, y }) => addVariant(fileId, revision, from, root, newChoice(document, from, at), x, y)).catch(ignore);
  const nameIn = (namesOf: (document: Contents) => Names) =>
    change(
      onLatest(source.load, ({ document, revision }) => {
        const { component, axes, choices } = namesOf(document);
        return nameVariants(fileId, revision, component, axes, choices);
      }),
    );
  const axesIn = (root: string) => {
    const axes = axesOf(file!.document, root);
    return {
      axes,
      onAxis: () => void nameIn((document) => withAxis(document, root)).catch(ignore),
      onAxisName: (at: number, name: string) => nameIn((document) => withAxisNamed(document, root, at, axes[at]!.name, name)),
      onOption: (at: number, option: string) => nameIn((document) => withOptionNamed(document, root, at, axes[at]!.name, option)),
      onAdd: (at: number) => void addVariantOf(root, at),
    };
  };
  const chooseVariant = (changesFor: typeof chosenFor) => (root: string) =>
    void change(onLatest(source.load, ({ document, revision }) => sendChanges(revision, changesFor(document, instances, root)))).catch(ignore);
  const act = (action: Action, ids: string[]) => {
    const send = (edit: Send) => void change(edit).catch(ignore);
    switch (action) {
      case "rename": {
        const { id, element } = layers.get(ids[0]!)!;
        return onNaming(
          renaming(element.name, (name) => edits.edit((revision) => changeElements(fileId, revision, { [id]: { name } }, null))),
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
          save: (name) => register(ids[0]!, name),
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
    if (chosenCommand === "paste") return paste();
    if (!chosenCommand || ids.length === 0) return false;
    if (chosenCommand === "copy") copy(ids);
    else act(chosenCommand, ids);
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
  useEffect(() => dropSelectedText(document), [selected]);
  useEffect(() => void (pageSeen.current = page?.id ?? firstPage), [pageSeen, page?.id, firstPage]);

  const asking = !!deletingId || !!asked || !!refused;
  useEffect(() => {
    onAsking(asking);
    return () => onAsking(false);
  }, [onAsking, asking]);

  useEffect(() =>
    onCommand((command) => {
      if (command === "saveAs") {
        leave();
        edits.confirm().catch(ignore);
      }
      if (command === "confirm") void edits.settle();
      if (command === "save" && (!covered || refused)) {
        edits.save(() => saveFile(fileId)).catch(ignore);
      }
      editSelected(command);
      if (!file || undoTarget(command, document.activeElement, covered || !!refused || !!playing) !== "file") return;
      setStuck(undefined);
      // 取り消しとやり直しで届くグループは、自分で作ったものでも選び直す。
      made.clear();
      const step: Send = async (revision) => {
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
      const left = pen && !covered && !refused && !playing && leavesPen(event, document.activeElement, !!document.querySelector(".menu"));
      if (left) leavePen();
      if (drawing || left || editSelected(command)) event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });

  return (
    <>
      <Activity mode={playing ? "hidden" : "visible"}>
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
          <div className="side">
            {access}
            <button type="button" className="button play" aria-label="プレビュー" title={startsFrom ? "プレビュー" : "このページに画面がありません"} disabled={!startsFrom} onClick={() => play(startsFrom!)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 5l12 7-12 7z" />
              </svg>
              <span>プレビュー</span>
            </button>
          </div>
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
            <div className="sidebar layers">
              <div className="segments" role="group" aria-label="一覧の種類">
                <button type="button" aria-pressed={listing === "layers"} onClick={() => setListing("layers")}>
                  レイヤー
                </button>
                <button type="button" aria-pressed={listing === "components"} onClick={() => setListing("components")}>
                  部品
                </button>
                <button type="button" aria-pressed={listing === "variables"} onClick={() => setListing("variables")}>
                  変数
                </button>
              </div>
              <Activity mode={listing === "layers" ? "visible" : "hidden"}>
                <LayerList layers={layers} selected={selected} covered={covered || !!refused} onSelect={setSelected} onMenu={openMenu} onPlace={placeLayers} onFix={(id, fix) => act(fix, [id])} />
              </Activity>
              {listing === "components" && (
                <ComponentList components={components} selected={selected} covered={covered || !!refused} onShow={showOriginal} onDrop={(id, at) => dropping.current?.(id, at)} />
              )}
              {listing === "variables" && file && <VariableList {...variables} shown={variable?.id} onShow={showVariable} onAdd={addVariable} />}
            </div>
          </div>
          <main className="editor" aria-label="キャンバス">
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
                linked={prototyping}
                middle={middle}
                reveal={reveal}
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
            variables={offered}
            onLatest={changeLatest}
            onName={nameColor}
            onPosition={position}
            onArrange={arrange}
            combine={{ onCombine: combine, onSeparate: separate }}
            onReplace={(image) => replace(image).catch(ignore)}
            onText={writeInPanel}
            path={path && !isStarting(path) ? { target: path, pen } : undefined}
            onStep={draw}
            onDone={() => setChosen("select")}
            edited={edited}
            axes={named ? axesIn(named) : undefined}
            original={original}
            variants={variants && { ...variants, onChoose: chooseVariant(chosenFor) }}
            ownTexts={ownTexts && { ...ownTexts, onText: (role, text) => changeEach({ [ownTexts.id]: { texts: { [role]: text } } }) }}
            modes={
              file &&
              page && {
                file: file.document.mode,
                page: page.mode,
                onFile: (mode) => changePages((revision) => changeFileMode(fileId, revision, mode)),
                onPage: (mode) => changePages((revision) => changePageMode(fileId, revision, page.id, mode)),
              }
            }
            prototype={
              prototyping && file && page && !variable ? (
                <PrototypeFields
                  key={selected.join()}
                  chosen={chosenElements}
                  {...screensFor(file.document, page, chosenElements)}
                  hover={hovers && { ...hovers, onChoose: chooseVariant(hoveredFor) }}
                  edits={edits}
                  onChange={changeEach}
                  onLatest={changeLatest}
                />
              ) : undefined
            }
            onPrototype={setPrototyping}
            onDetach={instances.length > 0 ? () => (leave(), act("detach", instances)) : undefined}
            variable={
              variable && (
                <VariableFields key={variable.id} variable={variable} places={usesOf(file!.document, variable.id)} edits={edits} onChange={(to) => editVariable(variable.id, to)} onSee={showIn} onDelete={() => askDeletion(variable.id)} />
              )
            }
          />
        </div>
      </Activity>
      {playing && loaded && <PreviewScreen latest={loaded} start={playing} covered={covered || !!refused} onEnd={() => setPlaying(undefined)} />}
      {menu && actions.length > 0 && (
        <LayerMenu {...menu} actions={actions} onAct={(action) => act(action, menu.ids.filter((id) => layers.has(id)))} onClose={() => setMenu(undefined)} />
      )}
      {deleting && (
        <ConfirmDialog
          {...deletion("ページ", deleting.name)}
          rows={unlinked}
          run={() => removePage(deleting, unlinked)}
          onClose={() => setDeleting(undefined)}
        />
      )}
      {asked && !refused && (
        <ConfirmDialog
          key={shownIn(asked)}
          title={asked.title}
          text={asked.text}
          rows={asked.rows.map(([label, value]) => [label, typeof value === "object" ? <><span className="swatch" style={{ background: hexOf(value) }} />{hexOf(value).toUpperCase()}</> : value])}
          action={asked.action}
          run={() => askDeletion(asked.id, asked)}
          other={asked.places.length > 0 ? { name: "使っている場所を見る", run: () => (setAsked(undefined), seePlaces(asked.places)) } : undefined}
          onClose={() => setAsked((now) => (now === asked ? undefined : now))}
        />
      )}
      {unusable.length > 0 && (
        <MissingFonts missing={unusable} waiting={waiting || !!refused} onContinue={() => onMissing([])} onReplace={replaceFonts} />
      )}
      {refused instanceof Loses && <FailureDialog {...erasing(refused.losses, () => erase(refused))} onClose={closeRefusal} />}
      {refused && !(refused instanceof Loses) && (
        <FailureDialog
          {...refused}
          reason={kept.refused.length > 0 ? TYPED : refused.reason}
          typed={kept.refused.map(({ text }) => text)}
          next={refused.places && { name: "使っている場所を見る", run: () => seePlaces(refused.places!) }}
          onClose={closeRefusal}
        />
      )}
    </>
  );
}
