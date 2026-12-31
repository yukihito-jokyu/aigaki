import type { Color, Contents, Element, Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import { tidy } from "../../render/path.ts";
import { around, cornersOf, endsOf, type Node, type Rect, resolve } from "../../render/scene.ts";
import type { Queued, QueuedRevision } from "../../sync/editing.ts";
import { shifted } from "./alignment.ts";
import { drawnFrame, nextName, numbered, pageOf, type Tool } from "./frames.ts";
import { isInOriginal, originalsIn } from "./originals.ts";
import { holderAt, modeIn, type Piece, piecesOf, placedIn, type Point } from "./selection.ts";

export type Shape = "rectangle" | "ellipse" | "line" | "polygon";

export type Placing = { tool: Exclude<Tool, "select" | "pen" | "pencil" | "text"> };

export type Drawn = Rect & { parent?: string } & Pick<Element, "frame" | Shape | "path" | "instance">;

export type Placed = { page: string; drawn: Drawn & { id: string } };

export const SHAPES: { shape: Shape; name: string; key?: string }[] = [
  { shape: "rectangle", name: "長方形", key: "R" },
  { shape: "ellipse", name: "楕円", key: "O" },
  { shape: "line", name: "直線", key: "L" },
  { shape: "polygon", name: "多角形" },
];

export const shapeShown = (tool: Tool): Shape => SHAPES.find(({ shape }) => shape === tool)?.shape ?? "rectangle";

const solid = (r: number, g: number, b: number): { direct: Color } => ({ direct: { r, g, b, a: 255 } });

export const NEW_FILL = solid(217, 217, 217);
export const NEW_STROKE = { color: solid(29, 36, 51), width: 1 };

const LOOKS: { [tool in Placing["tool"]]: Pick<Element, "frame" | Shape> } = {
  frame: { frame: { mode: "", fill: solid(255, 255, 255) } },
  rectangle: { rectangle: { fill: NEW_FILL, opacity: 100, cornerRadius: { direct: 0 } } },
  ellipse: { ellipse: { fill: NEW_FILL, opacity: 100 } },
  line: { line: { stroke: NEW_STROKE, opacity: 100, rising: false } },
  polygon: { polygon: { fill: NEW_FILL, opacity: 100, sides: 5 } },
};

export const newFrame = (rect: Rect): Drawn => ({ ...rect, ...LOOKS.frame });

function nodeOf(rect: Rect, { ellipse, line, polygon }: Pick<Element, Shape>): Node {
  const box = { ...rect, id: "", locked: false, opacity: 100 };
  if (line) return { ...box, type: "line", stroke: { color: NEW_STROKE.color.direct, width: NEW_STROKE.width }, ends: endsOf(rect, line.rising) };
  if (polygon) return { ...box, type: "polygon", corners: cornersOf(rect, polygon.sides) };
  return ellipse ? { ...box, type: "ellipse" } : { ...box, type: "rectangle", radius: 0 };
}

export function drawnElement({ tool, from, to }: Placing & { from: Point; to: Point }, zoom: number, pieces: Piece[]): Drawn | undefined {
  const rectIn = (origin: Point) => {
    const inside = ({ x, y }: Point) => ({ x: x - origin.x, y: y - origin.y });
    return drawnFrame({ from: inside(from), to: inside(to) }, zoom, tool === "line" ? Math.max : Math.min);
  };
  const rising = (to.x - from.x) * (to.y - from.y) < 0;
  const look = tool === "line" ? { line: { ...LOOKS.line.line!, rising } } : LOOKS[tool];
  const onPage = rectIn({ x: 0, y: 0 });
  const parent = onPage && tool !== "frame" ? holderAt(pieces, from, () => nodeOf(onPage, look)) : undefined;
  const rect = parent ? rectIn(parent) : onPage;
  if (!rect) return undefined;
  return { ...rect, ...(parent && { parent: parent.id }), ...look };
}

const originalNamed = ({ elements, components }: Contents, component: string) => elements![components![component]![0]!.root]!;

export function droppedInstance(document: LaidOut, page: Page, component: string, at: Point, pieces: Piece[], engine?: Engine): Drawn {
  const instance = { component, choice: document.components![component]![0]!.choice, texts: null };
  const empty = { x: 0, y: 0, width: 0, height: 0 };
  const boxes = new Map<string, Rect>();
  const droppedIn = (holder?: Piece) => {
    const mode = modeIn(document, page, holder ? [...holder.within, holder.node.id] : []);
    const box = boxes.get(mode) ?? around(resolve(...placedIn(mode, document, { dropped: { ...ADDED, ...empty, instance } }, engine))) ?? empty;
    boxes.set(mode, box);
    return { box, placed: { ...box, x: at.x - box.width / 2, y: at.y - box.height / 2 } };
  };
  const originals = originalsIn(document);
  const outside = pieces.map((piece) => (isInOriginal(originals, piece.within) ? { ...piece, holds: false } : piece));
  const parent = holderAt(outside, at, (holder) => nodeOf(droppedIn(holder).placed, {}));
  const { box, placed } = droppedIn(outside.find(({ node }) => node === parent));
  const inside = (axis: "x" | "y") => shifted(Math.round(placed[axis] - (parent?.[axis] ?? 0)), -box[axis]);
  return { ...empty, x: inside("x"), y: inside("y"), ...(parent && { parent: parent.id }), instance };
}

const APART = 40;

export function besideGroup(document: LaidOut, page: Page, id: string, engine?: Engine): Point {
  const nodeIn = (pieces: Piece[]) => {
    const group = pieces.find(({ node }) => node.id === id)?.node;
    return group?.type === "group" ? group : { x: 0, y: 0, width: 0, height: 0, origin: { x: 0, y: 0 } };
  };
  const { origin, ...group } = nodeIn(piecesOf(document, page));
  const original = nodeIn(piecesOf(...placedIn(page.mode || document.mode, document, { [id]: document.elements![id]! }, engine)));
  const [from, y, { width, height }] = [original.x - original.origin.x, origin.y + original.y - original.origin.y, original];
  const level = resolve(document, page).filter((node) => node.y < y + height + APART && node.y + node.height + APART > y);
  let left = group.x + group.width + APART;
  const near = () => level.filter((node) => node.x < left + width + APART && node.x + node.width + APART > left);
  for (let found = near(); found.length > 0; found = near()) left = Math.max(...found.map((node) => node.x + node.width + APART));
  return { x: tidy(left - from), y: origin.y };
}

export function nameOfNew(document: Contents, page: Page, drawn: Drawn): string {
  if (drawn.instance) return originalNamed(document, drawn.instance.component).name;
  const name = drawn.path ? "パス" : SHAPES.find(({ shape }) => drawn[shape])?.name;
  return name ? numbered(name, Object.values(document.elements ?? {}).map((element) => element!.name)) : nextName(document, page);
}

const ADDED = { name: "", hidden: false, locked: false, children: null };

export function withDrawn(document: Contents, page: Page, { id, parent, ...drawn }: Drawn & { id: string }): Contents {
  const { elements, pages } = document;
  const holder = parent === undefined ? undefined : elements?.[parent];
  if (elements?.[id] || (parent !== undefined && !holder)) return document;
  const element: Element = { ...ADDED, ...drawn };
  const added = <T extends { children: string[] | null }>(to: T): T => ({ ...to, children: [...(to.children ?? []), id] });
  if (holder) return { ...document, elements: { ...elements, [id]: element, [parent!]: added(holder) } };
  return { ...document, elements: { ...elements, [id]: element }, pages: pages!.map((shown) => (shown.id === page.id ? added(shown) : shown)) };
}

export function withPlaced(document: Contents, placing: Placed[]): Contents {
  return placing.reduce((placed, { page, drawn }) => {
    const holder = pageOf(placed, page);
    return holder ? withDrawn(placed, holder, drawn) : placed;
  }, document);
}

export const withoutPlaced = (placing: Placed[], arrived: Placed) => placing.filter((one) => one !== arrived);

type Create = (revision: QueuedRevision, element: Placed["drawn"] & { page: string; name: string }) => Promise<number>;

export const saveDrawn = (page: Page, drawn: Placed["drawn"], create: Create) => ({ document, revision }: Queued<{ document: Contents }>) =>
  create(revision, { ...drawn, page: page.id, name: nameOfNew(document, pageOf(document, page.id) ?? page, drawn) });
