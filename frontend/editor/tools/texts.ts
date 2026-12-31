import type { Contents, Element, Page, Snapshot, Text } from "../../render/document.ts";
import { type LaidOut, laidOut, laidOutWithFonts } from "../../render/layout.ts";
import { type Engine, fits, type Letters, sizeOf } from "../../render/paragraph.ts";
import type { PathShape } from "../../render/path.ts";
import { everyText, lettersOf, type Rect } from "../../render/scene.ts";
import { type Editing, onRefused, type Queued, type QueuedRevision, type Sent } from "../../sync/editing.ts";
import type { ElementChange } from "../panels/values.ts";
import { numbered } from "./frames.ts";
import { frameAt, type Piece, piecesAt, type Point } from "./selection.ts";

export type Changes = { [id: string]: ElementChange };

export type NewText = Rect & { id: string; page: string; parent?: string; name: string; text: Text };

export type Writing = { id: string; page: string; parent?: string; origin: Point; element: Element & { text: Text }; text: string };

const LINE_HEIGHT = 24;

const NEW_TEXT: Text = {
  text: "",
  role: "",
  color: { direct: { r: 15, g: 28, b: 38, a: 255 } },
  fontSize: { direct: 16 },
  font: "",
  lineHeight: { direct: LINE_HEIGHT },
  align: "",
  autoWidth: true,
};

const LETTERS = ["text", "font", "fontSize", "lineHeight", "align", "autoWidth"] as const;

const lettersIn = (change: ElementChange): Partial<Text> =>
  Object.fromEntries(LETTERS.flatMap((item) => (change[item] === undefined ? [] : [[item, item === "lineHeight" ? { direct: change[item] } : change[item]]])));

const resizes = (change: ElementChange) => change.width !== undefined || change.height !== undefined || Object.keys(lettersIn(change)).length > 0;

export const touchesText = ({ elements }: Contents, changes: Changes) =>
  Object.entries(changes).some(([id, change]) => (!elements?.[id] || elements[id].text) && resizes(change));

function rewritten(document: LaidOut, changes: Changes) {
  const wanted = Object.entries(changes).filter(([id, change]) => document.elements?.[id]?.text && resizes(change));
  if (wanted.length === 0) return [];
  const elements = { ...document.elements };
  for (const [id, change] of wanted) elements[id] = { ...elements[id]!, text: { ...elements[id]!.text!, ...lettersIn(change) } };
  const nodes = new Map(everyText({ ...document, elements }).map((node) => [node.id, node]));
  return wanted.flatMap(([id, change]) => {
    const node = nodes.get(id);
    if (!node) return [];
    const width = change.width === node.width ? undefined : change.width;
    const letters: Letters = { ...node, ...(width !== undefined && { autoWidth: false }) };
    return [{ id, change, letters, width: Math.max(1, width ?? node.width) }];
  });
}

export function fitted(engine: Engine, document: LaidOut, changes: Changes): Changes {
  const texts = rewritten(document, changes).map(({ id, change: { y, height, ...change }, letters, width }) => {
    const moved = height === undefined && y !== undefined ? { y } : {};
    return [id, { ...change, ...moved, autoWidth: letters.autoWidth, ...sizeOf(engine, letters, width) }];
  });
  return { ...changes, ...Object.fromEntries(texts) };
}

export class Unfit extends Error {}

const shown = (engine: Engine, letters: Letters, width: number) => fits(letters, sizeOf(engine, letters, width));

const UNREADABLE = "この値では、文字を表示できません。";

export async function fit(engine: Engine, document: LaidOut, changes: Changes): Promise<Changes> {
  const texts = rewritten(document, changes);
  await engine.fonts.prepare(texts.map(({ letters }) => letters));
  const sized = fitted(engine, document, changes);
  for (const { change, letters, width } of texts) {
    const { font = "", fontSize, lineHeight } = change;
    const variable = document.numbers?.[fontSize?.variable ?? ""];
    const sizes = variable ? [variable.light, variable.dark] : [letters.fontSize];
    if (!engine.fonts.has(font)) throw new Unfit(`「${font}」の書体を読み込めませんでした。`);
    if ((fontSize ?? lineHeight) !== undefined && !sizes.every((fontSize) => shown(engine, { ...letters, fontSize }, width))) throw new Unfit(UNREADABLE);
  }
  return sized;
}

const sizedBy = ({ fontSize, lineHeight }: Text, variable: string) => fontSize.variable === variable || lineHeight?.variable === variable;

export async function fitVariable(engine: Engine, document: LaidOut, variable: string, value: number): Promise<void> {
  const numbers = { ...document.numbers, [variable]: { ...document.numbers![variable]!, light: value, dark: value } };
  const texts = everyText({ ...document, numbers }).filter(({ id }) => sizedBy(document.elements![id]!.text!, variable));
  await engine.fonts.prepare(texts);
  if (!texts.every((text) => shown(engine, text, Math.max(1, text.width)))) throw new Unfit(UNREADABLE);
}

export function sizeAt(engine: Engine, document: LaidOut, id: string, variable: string, mode: string) {
  const { text, width } = document.elements![id]!;
  if (!text || !sizedBy(text, variable)) return undefined;
  const letters = lettersOf(document, text, mode);
  const size = sizeOf(engine, letters, Math.max(1, width));
  return fits(letters, size) ? size : undefined;
}

type Change = Partial<Rect> & { text?: string; autoWidth?: boolean; rising?: boolean; path?: PathShape };

export function applied(element: Element, { text, autoWidth, rising, path: shape, ...rect }: Change): Element {
  const { text: before, line, path } = element;
  return {
    ...element,
    ...rect,
    ...(before && { text: { ...before, text: text ?? before.text, autoWidth: autoWidth ?? before.autoWidth } }),
    ...(rising !== undefined && line && { line: { ...line, rising } }),
    ...(shape && path && { path: { ...path, ...shape } }),
  };
}

export function writeAt(document: Contents, page: Page, pieces: Piece[], at: Point): Writing {
  const frame = frameAt(pieces, at);
  const origin = frame ? { x: frame.x, y: frame.y } : { x: 0, y: 0 };
  const holder: Pick<Page, "children"> = frame ? document.elements![frame.id]! : page;
  const element = {
    name: numbered("文字", (holder.children ?? []).map((id) => document.elements![id]!.name)),
    x: Math.round(at.x - origin.x),
    y: Math.round(at.y - origin.y - LINE_HEIGHT / 2),
    width: 0,
    height: LINE_HEIGHT,
    hidden: false,
    locked: false,
    children: null,
    text: NEW_TEXT,
  };
  return { id: crypto.randomUUID(), page: page.id, parent: frame?.id, origin, element, text: "" };
}

export function rewrite(document: Contents, page: Page, node: Piece["node"]): Writing | undefined {
  const element = document.elements![node.id];
  if (!element?.text) return undefined;
  const [parent] = Object.entries(document.elements!).find(([, element]) => element!.children?.includes(node.id)) ?? [];
  return {
    id: node.id,
    page: page.id,
    parent,
    origin: { x: node.x - element.x, y: node.y - element.y },
    element: { ...element, text: element.text },
    text: element.text.text.replace(/\r\n?/g, "\n"),
  };
}

export function rewritePressed(document: Contents, page: Page, pieces: Piece[], at: Point, zoom: number, pressedUnit?: string): Writing | undefined {
  const pressed = piecesAt(pieces, at, zoom).at(-1)?.node;
  return pressed && pressed.id === pressedUnit ? rewrite(document, page, pressed) : undefined;
}

function placeOf(document: Contents, { parent, origin, element }: Writing) {
  if (parent !== undefined && document.elements?.[parent]) return { parent, x: element.x, y: element.y };
  return parent === undefined ? { x: element.x, y: element.y } : { x: element.x + origin.x, y: element.y + origin.y };
}

export function withWriting(engine: Engine, document: LaidOut, writing: Writing): LaidOut {
  const { id, text } = writing;
  const placed = laidOut(withText(document, writing), engine);
  return laidOut(withElement(placed, id, fitted(engine, placed, { [id]: { text } })[id]!), engine);
}

export const withText = (document: Contents, writing: Writing): Contents =>
  withElement(document.elements?.[writing.id] ? document : withNew(document, writing), writing.id, { text: writing.text });

function withElement(document: Contents, id: string, change: Parameters<typeof applied>[1]): Contents {
  return { ...document, elements: { ...document.elements, [id]: applied(document.elements![id]!, change) } };
}

function withNew(document: Contents, writing: Writing): Contents {
  const { parent, x, y } = placeOf(document, writing);
  const added = <T extends { children: string[] | null }>(to: T): T => ({ ...to, children: [...(to.children ?? []), writing.id] });
  const elements = { ...document.elements, [writing.id]: { ...writing.element, x, y } };
  if (parent !== undefined) return { ...document, elements: { ...elements, [parent]: added(document.elements![parent]!) } };
  return { ...document, elements, pages: document.pages!.map((page) => (page.id === writing.page ? added(page) : page)) };
}

export const finishing = (begun: { from: Writing }, read: (stay: boolean) => string, onWrite: (writing: Writing) => void) => (stay: boolean) => {
  const text = read(stay);
  if (text !== begun.from.text) onWrite((begun.from = { ...begun.from, text }));
  return undefined;
};

export type Kept = { arriving: Writing[]; refused: Writing[] };

export const NONE_KEPT: Kept = { arriving: [], refused: [] };

export function keeping(edits: Editing, show: (kept: Kept) => void) {
  const { hold, confirm } = edits.draft();
  let kept = NONE_KEPT;
  const set = (next: Partial<Kept>) => {
    kept = { ...kept, ...next };
    show(kept);
  };
  return {
    keep(writing: Writing, send: () => Sent): Sent {
      let sent!: Sent;
      const refuse = () => {
        if (writing.text.trim()) set({ refused: [...kept.refused.filter(({ id }) => id !== writing.id), writing] });
      };
      set({ arriving: [...kept.arriving, writing] });
      hold(
        () => (sent = onRefused(send(), refuse)),
        () => set({ arriving: kept.arriving.filter((one) => one !== writing) }),
      );
      confirm();
      return sent;
    },
    discard: () => set({ refused: [] }),
  };
}

type Send = {
  create: (revision: QueuedRevision, text: NewText) => Promise<number>;
  change: (revision: QueuedRevision, changes: Changes) => Promise<number>;
  remove: (revision: QueuedRevision, ids: string[]) => Promise<number>;
};

type Load = () => Promise<Queued<Snapshot>>;

async function sendLatest(engine: Engine, load: Load, prepare: (document: LaidOut, revision: QueuedRevision) => Promise<() => Promise<number>>): Promise<number> {
  for (let now = await load(); ; ) {
    const send = await prepare(await laidOutWithFonts(engine, now.document), now.revision);
    const { document, revision } = await load();
    if (revision === now.revision) return send();
    now = { document, revision };
  }
}

export const saveChanges = (engine: Engine, load: Load, changesOf: (document: LaidOut) => Changes, change: Send["change"]) =>
  sendLatest(engine, load, async (document, revision) => {
    const sized = await fit(engine, document, changesOf(document));
    return () => change(revision, sized);
  });

export function save(engine: Engine, load: Load, writing: Writing, { create, change, remove }: Send): Promise<number> {
  const { id, text } = writing;
  if (text.trim()) {
    return sendLatest(engine, load, async (document, revision) => {
      if (document.elements?.[id]) {
        const sized = await fit(engine, document, { [id]: { text } });
        return () => change(revision, sized);
      }
      const added = await newText(engine, document, writing);
      return () => create(revision, added);
    });
  }
  return sendLatest(engine, load, async (document, revision) => async () => (document.elements?.[id] ? remove(revision, [id]) : revision));
}

async function newText(engine: Engine, document: LaidOut, writing: Writing): Promise<NewText> {
  const { id, page, text, element } = writing;
  const { width, height } = (await fit(engine, laidOut(withNew(document, writing), engine), { [id]: { text } }))[id]!;
  return { id, page, name: element.name, ...placeOf(document, writing), width: width!, height: height!, text: { ...element.text, text } };
}
