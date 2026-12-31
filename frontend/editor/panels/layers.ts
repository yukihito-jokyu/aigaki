import type { Contents, Element, Page } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import { around, cornersOf, type Node, type Rect } from "../../render/scene.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";
import { calledIn, holdsComponent, originalsIn } from "../tools/originals.ts";
import { drawnIn, encloses, flows, holds, isInSight, isScreen, modeIn, movedBy, outermost, overlap, type Piece, piecesOf, placedIn, type Point, pull, showsIn } from "../tools/selection.ts";

export type Fix = "unlock" | "show";

export type Layer = {
  id: string;
  name: string;
  element: Element;
  within: string[];
  original?: string;
  holdsComponent: boolean;
  behind?: string;
  front?: string;
  holds: boolean;
  covered: boolean;
  fixed: boolean;
  fix?: Fix;
};

export type Layers = ReadonlyMap<string, Layer>;

export function layersOf(document: Contents, page?: Page): Layers {
  const layers = new Map<string, Layer>();
  const originals = originalsIn(document);
  const called = calledIn(document);
  const visit = (ids: string[], within: string[], above: { locked: boolean; hidden: boolean }) => {
    const rows = ids.map((id, index) => ({ id, index }));
    for (const { id, index } of flows(document.elements![within.at(-1) ?? ""]) ? rows : rows.reverse()) {
      const element = document.elements![id]!;
      const covered = above.locked || above.hidden;
      layers.set(id, {
        id,
        name: called.get(id) ?? element.name,
        element,
        within,
        original: originals.get(id),
        holdsComponent: holdsComponent(document, originals, id),
        behind: ids[index - 1],
        front: ids[index + 1],
        holds: holds(element) || !!element.group,
        covered,
        fixed: covered || element.locked || element.hidden,
        fix: above.locked ? undefined : element.locked ? "unlock" : element.hidden ? "show" : undefined,
      });
      visit(element.children ?? [], [...within, id], { locked: above.locked || element.locked, hidden: above.hidden || element.hidden });
    }
  };
  try {
    visit(page?.children ?? [], [], { locked: false, hidden: false });
    return layers;
  } catch {
    return new Map();
  }
}

export const rowsOf = (layers: Layers, opened: ReadonlySet<string>): Layer[] =>
  [...layers.values()].filter(({ within }) => within.every((id) => opened.has(id)));

export const originalAround = (layers: Layers, id: string): Layer | undefined =>
  [...(layers.get(id)?.within ?? []), id].flatMap((id) => layers.get(id) ?? []).find(({ original }) => original !== undefined);

export const ancestorsOf = (layers: Layers, ids: string[]): string[] => [...new Set(ids.flatMap((id) => layers.get(id)?.within ?? []))];

export const opening = (opened: ReadonlySet<string>, above: string[], dragging: boolean): ReadonlySet<string> =>
  dragging ? opened : new Set([...opened, ...above]);

export const sameRows = (a: Layer[], b: Layer[]): boolean =>
  a.length === b.length && a.every(({ id, within, fixed }, index) => id === b[index]!.id && within.length === b[index]!.within.length && fixed === b[index]!.fixed);

export const picked = (layers: Layers, selected: string[], id: string, adding: boolean): string[] =>
  editable(layers, selected.includes(id) ? selected : [...(adding ? selected : []), id]);

const ROW = 34;

export function heightIn({ top, height }: { top: number; height: number }, scrolled: number, y: number): number {
  const at = (Math.min(Math.max(y - top, 0), height) + scrolled) / ROW;
  return y < top || y > top + height ? Math.round(at) : at;
}

export const lineIn = (height: number, scrolled: number, row: number): number =>
  Math.min(Math.max(row * ROW - 2, scrolled), scrolled + height - 2);

export function heldRow(layers: Layers, { id, ids }: RowPress): Layer {
  const layer = layers.get(id)!;
  return ids.length > 1 ? { ...layer, element: { ...layer.element, name: `${ids.length} 個: ${layer.element.name}` } } : layer;
}

export type RowPress = { id: string; ids: string[]; from: number; at: number; moved: boolean; rows: Layer[] };

export const pulled = (press: RowPress, clientY: number, at: number): RowPress => ({ ...press, at, moved: press.moved || Math.abs(clientY - press.from) >= SMALLEST_DRAG });

export function dragOn(press: RowPress | undefined, rows: Layer[], covered: boolean): RowPress | undefined {
  if (covered || !press) return undefined;
  if (sameRows(press.rows, rows)) return press;
  const choosable = new Set(rows.filter(({ fixed }) => !fixed).map(({ id }) => id));
  return !press.moved && press.ids.every((id) => choosable.has(id)) ? { ...press, rows } : undefined;
}

// 押してから離すまでに行の並びが変わると、押した行と、カーソルの下の行が違う。
type Pointed = { pressed?: string; under?: string };

export const clickedRow = ({ pressed, under }: Pointed): string | undefined => under ?? pressed;

export const menuRow = ({ pressed, under }: Pointed): string | undefined => pressed ?? under;

export const endsDrag = (dragged: boolean, { detail }: { detail: number }): boolean => dragged && detail > 0;

export type Drop = { parent?: string; before?: string; row: number; depth: number; inside: boolean };

const holderIn = (layers: Layers, path: string[]): string | undefined => path.filter((id) => holds(layers.get(id)!.element)).at(-1);

export function dropAt(layers: Layers, rows: Layer[], opened: ReadonlySet<string>, moving: string[], at: number): Drop | undefined {
  const moved = new Set(moving);
  const staying = (id: string | undefined): string | undefined => {
    let found = id;
    while (found !== undefined && moved.has(found)) found = layers.get(found)!.front;
    return found;
  };
  const row = Math.max(0, Math.floor(at));
  const layer = rows[row];
  if (!layer) return { before: staying(rows.filter(({ within }) => within.length === 0).at(-1)?.id), row: rows.length, depth: 0, inside: false };
  const { id, within, holds, front, element } = layer;
  const part = at - row;
  const inside = holds && part >= 0.25 && part < 0.75;
  const below = part >= 0.5;
  const enters = inside || (holds && below && opened.has(id) && !!element.children?.length);
  const parents = enters ? [...within, id] : within;
  if (parents.some((above) => moved.has(above) || layers.get(above)!.element.locked)) return undefined;
  if (parents.some((above) => layers.get(above)!.original !== undefined) && moving.some((id) => layers.get(id)?.holdsComponent)) return undefined;
  const holder = layers.get(holderIn(layers, parents) ?? "")?.element;
  if (holder && !holder.frame && moving.flatMap((id) => layers.get(id) ?? []).some((layer) => isScreen(layer.element, layer.within))) return undefined;
  const parent = parents.at(-1);
  const above = layers.get(parent ?? "")?.element;
  const next = () => {
    if (inside) return undefined;
    if (flows(above)) return enters ? above!.children![0] : below ? front : id;
    return enters ? undefined : below ? id : front;
  };
  return { parent, before: staying(next()), row: below && !inside ? row + 1 : row, depth: parents.length, inside };
}

const STEP = 16;
const ROUND = 64;

const squareOf = ({ x, y, width, height }: Rect): Point[] => [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];

function outlineOf(node: Node): Point[] {
  if (node.type === "line") return node.ends;
  if (node.type === "polygon") return node.corners;
  if (node.type === "ellipse") return cornersOf(node, ROUND);
  const { x, y, width, height } = node;
  const radius = node.type === "rectangle" ? Math.min(node.radius, width / 2, height / 2) : 0;
  if (radius === 0) return squareOf(node);
  const rounded = cornersOf({ x, y, width: radius * 2, height: radius * 2 }, ROUND);
  return rounded.map((at) => ({ x: at.x > x + radius ? at.x + width - radius * 2 : at.x, y: at.y > y + radius ? at.y + height - radius * 2 : at.y }));
}

function sidesOf(corners: Point[]): ((at: Point) => number)[] {
  return corners.flatMap((from, i) => {
    const to = corners[(i + 1) % corners.length]!;
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy);
    return length > 1e-6 ? [({ x, y }: Point) => (dx * (y - from.y) - dy * (x - from.x)) / length] : [];
  });
}

function shownOn(shape: Point[]): (node: Node) => boolean {
  const reach = (sides: ReturnType<typeof sidesOf>, corners: Point[]) => sides.every((depthOf) => corners.some((at) => depthOf(at) >= 0.5));
  const sides = sidesOf(shape);
  return (node) => {
    const outline = outlineOf(node);
    return reach(sides, outline) && reach(sidesOf(outline), shape);
  };
}

const cut = (corners: Point[], within: Point[]): Point[] =>
  sidesOf(within).reduce((left, depthOf) => {
    const depths = left.map(depthOf);
    return left.flatMap((at, i) => {
      const [next, depth, after] = [left[(i + 1) % left.length]!, depths[i]!, depths[(i + 1) % left.length]!];
      const share = depth / (depth - after);
      const crossing = { x: at.x + (next.x - at.x) * share, y: at.y + (next.y - at.y) * share };
      return [...(depth >= 0 ? [at] : []), ...(depth >= 0 !== after >= 0 ? [crossing] : [])];
    });
  }, corners);

const boxAround = (points: Point[]): Rect => around(points.map((at) => ({ ...at, width: 0, height: 0 }))) ?? { x: 0, y: 0, width: -1, height: -1 };

function roomIn(layers: Layers, path: string[]): { room?: Rect; clip?: Rect; shape?: Point[] } {
  const at = { x: 0, y: 0 };
  let clip: Rect | undefined;
  let room: Rect | undefined;
  let shape: Point[] | undefined;
  for (const id of path) {
    const { element } = layers.get(id)!;
    at.x += element.x;
    at.y += element.y;
    if (!holds(element)) continue;
    const box = { ...at, width: element.width, height: element.height };
    const sides = element.ellipse ? ROUND : element.polygon?.sides;
    const outline = sides ? cut(cornersOf(box, sides), squareOf(clip ?? box)) : undefined;
    const seen = outline ? boxAround(outline) : clip ? overlap(clip, box) : box;
    const isSeen = seen.width > 0 && seen.height > 0;
    if (element.frame) clip = isSeen ? seen : box;
    room = isSeen ? seen : clip;
    shape = isSeen ? outline : undefined;
  }
  return { room, clip, shape };
}

function spotsIn(room: Rect, clip: Rect | undefined, box: Rect, shaped = false): Point[] {
  const [x, y] = [pull(box.x, box.width, room.x, room.width), pull(box.y, box.height, room.y, room.height)];
  const center = shaped ? { x: Math.round(room.x + (room.width - box.width) / 2 - box.x), y: Math.round(room.y + (room.height - box.height) / 2 - box.y) } : { x, y };
  const steps = Array.from({ length: Math.ceil(Math.max(room.width + box.width, room.height + box.height) / STEP) }, (_, index) => index * STEP);
  const spots = steps.map((step) => ({ x: x + Math.sign(x || center.x) * step, y: y + Math.sign(y || center.y) * step }));
  return [...spots, center].filter((by, index) => index === 0 || by === center || !clip || encloses(clip, { ...box, x: box.x + by.x, y: box.y + by.y }));
}

function mostOf<T>(some: T[], count: (one: T) => number): T[] {
  const counts = some.map(count);
  const most = Math.max(...counts);
  return some.filter((_, index) => counts[index] === most);
}

const SIDE = 16;
const MAX_CELLS = 16;

type Rest = { seen: Rect; order: number };

function cellsOver(area: Rect) {
  const rows = Array.from({ length: SIDE }, () => Array.from({ length: SIDE }, (): Rest[] => []));
  const [all, large]: Rest[][] = [[], []];
  const cellAt = (at: number, from: number, size: number) => Math.min(Math.max(Math.floor(((at - from) / (size || 1)) * SIDE), 0), SIDE - 1);
  const cellsAt = ({ x, y, width, height }: Rect): Rest[][] | undefined => {
    const [left, right] = [cellAt(x, area.x, area.width), cellAt(x + width, area.x, area.width)];
    const [top, bottom] = [cellAt(y, area.y, area.height), cellAt(y + height, area.y, area.height)];
    if ((right - left + 1) * (bottom - top + 1) > MAX_CELLS) return undefined;
    const found: Rest[][] = [];
    for (let row = top; row <= bottom; row++) for (let column = left; column <= right; column++) found.push(rows[row]![column]!);
    return found;
  };
  return {
    put: (rest: Rest) => [all, ...(cellsAt(rest.seen) ?? [large])].forEach((cell) => cell.push(rest)),
    inside: (rect: Rect) => cellsAt(rect) ?? [all],
    outside: (rect: Rect) => [large, ...(cellsAt(rect)?.slice(0, 1) ?? [])],
  };
}

function piecesMovedInto(document: LaidOut, page: Page, layers: Layers, ids: string[], path: string[], engine?: Engine): Piece[] {
  const apart = ids.map((id): [string, Element] => {
    const above = layers.get(id)!.within.map((parent) => layers.get(parent)!.element);
    const [x, y] = [above.reduce((sum, { x }) => sum + x, 0), above.reduce((sum, { y }) => sum + y, 0)];
    return [`around ${id}`, { name: "", x, y, width: 0, height: 0, hidden: false, locked: false, children: [id], group: {} }];
  });
  return piecesOf(...placedIn(modeIn(document, page, path), document, Object.fromEntries(apart), engine));
}

export function shiftsInto(document: LaidOut, page: Page, pieces: Piece[], ids: string[], { parent, before }: Pick<Drop, "parent" | "before">, engine?: Engine): { [id: string]: Point } {
  const layers = layersOf(document, page);
  const path = parent === undefined ? [] : [...layers.get(parent)!.within, parent];
  const { room, clip, shape } = roomIn(layers, path);
  if (!room || flows(layers.get(parent!)!.element)) return {};
  const isShown = shape && shownOn(shape);
  const shown = drawnIn(pieces);
  const entering = outermost(pieces, ids).filter((id) => shown.has(id) && holderIn(layers, layers.get(id)!.within) !== holderIn(layers, path));
  if (entering.length === 0) return {};
  const moved = piecesMovedInto(document, page, layers, entering, path, engine);
  const [drawn, whole] = [drawnIn(moved), drawnIn(moved, true)];
  const orders = new Map(entering.map((id, order) => [id, order]));
  const isIn = ({ node, within }: Piece, id?: string) => id !== undefined && (node.id === id || within.includes(id));
  const others = pieces.filter(({ node, within }) => node.type !== "group" && ![node.id, ...within].some((id) => orders.has(id)));
  const next = others.findIndex((piece) => isIn(piece, before));
  const at = next < 0 ? others.map((piece) => isIn(piece, parent)).lastIndexOf(true) + 1 || others.length : next;
  const [behind, front] = [cellsOver(clip ?? room), cellsOver(clip ?? room)];
  others.forEach((piece, index) => isInSight(piece) && (index < at ? behind : front).put({ seen: piece.seen, order: index < at ? -1 : Infinity }));
  const still = { x: 0, y: 0 };

  const place = (ids: string[], beside?: Point): { by: Point; kept: string[] } => {
    const from = orders.get(ids[0]!)!;
    const [own, all] = [ids.flatMap((id) => drawn.get(id)!), ids.flatMap((id) => whole.get(id)!)];
    const box = around(all)!;
    const fits = box.width <= room.width && box.height <= room.height;
    const moved = (node: Node, by: Point) => movedBy(node, { dx: by.x, dy: by.y });
    const isSeen = (nodes: Node[], range: Rect, by: Point) => nodes.some((node) => showsIn(range, moved(node, by)));
    const enters = (by: Point) => isSeen(own, room, by) && (!isShown || own.some((node) => isShown(moved(node, by))));
    const shows = (id: string, by: Point) => !clip || isSeen(drawn.get(id)!, clip, by);
    const parts = (nodes: Node[], by: Point): Rect[] => {
      const found: Rect[] = [];
      for (const node of nodes) {
        const at = moved(node, by);
        if (!clip || showsIn(clip, at)) found.push(clip ? overlap(at, clip) : at);
      }
      return found;
    };
    const isCovered = (part: Rect) => front.outside(part).some((cell) => cell.some(({ seen, order }) => order > from && encloses(seen, part)));
    const hides = (id: string, by: Point) => parts(whole.get(id)!, by).some((part) => behind.inside(part).some((cell) => cell.some(({ seen, order }) => order < from && encloses(part, seen))) || isCovered(part));
    const settle = (by: Point, kept = ids) => {
      for (const id of kept) for (const seen of parts(whole.get(id)!, by)) for (const side of [behind, front]) side.put({ seen, order: orders.get(id)! });
      return { by, kept };
    };
    if (enters(still) && ids.every((id) => shows(id, still))) return settle(still);

    const tight = fits || own.length === all.length ? box : around(own)!;
    const boxes = all.length > 1 ? [tight, own[0]!] : [box];
    const spotsOf = (shaped: boolean) => boxes.flatMap((box) => spotsIn(room, clip, box, shaped)).concat(clip && !(tight === box && clip === room) ? spotsIn(clip, clip, box) : []);
    const plain = spotsOf(false);
    const spots = shape && !plain.some(enters) ? spotsOf(true) : plain;
    const far = (by: Point) => (beside ? Math.hypot(by.x - beside.x, by.y - beside.y) : 0);
    const nearest = [beside ?? still, ...spots].sort((a, b) => far(a) - far(b));
    const tries = nearest.filter(enters).map((by) => ({ by, kept: ids.filter((id) => !parts(drawn.get(id)!, by).every(isCovered)) }));
    const uncut = (by: Point) => ids.filter((id) => !clip || whole.get(id)!.every((node) => encloses(clip, moved(node, by))));
    const best = mostOf(mostOf(tries, ({ kept }) => kept.length), ({ by }) => uncut(by).length);
    const free = best.find(({ by, kept }) => kept.length > 0 && !kept.some((id) => hides(id, by)));
    if (ids.length === 1) return settle(free?.by ?? nearest.find((by) => shows(ids[0]!, by)) ?? still);
    const { by, kept } = free ?? best[0] ?? { by: still, kept: [] };
    return settle(by, kept);
  };
  const { by, kept } = place(entering);
  const together = new Set(kept);
  return Object.fromEntries(entering.map((id) => [id, together.has(id) ? by : place([id], by).by]));
}

export type Action = "rename" | "duplicate" | "group" | "ungroup" | "register" | "detach" | "forward" | "backward" | "hide" | "lock" | "delete" | Fix;

export function actionsOf(layers: Layers, ids: string[]): Action[] {
  const chosen = ids.flatMap((id) => layers.get(id) ?? []);
  const [first, ...others] = chosen;
  if (!first) return [];
  if (chosen.some(({ fixed }) => fixed)) return others.length === 0 && first.fix ? [first.fix] : [];
  const picked = new Set(ids);
  const movable = (side: "behind" | "front") => chosen.some((layer) => layer[side] !== undefined && !picked.has(layer[side]));
  return [
    ...(others.length === 0 ? (["rename"] as const) : []),
    "duplicate",
    "group",
    ...(chosen.some(({ element, original }) => element.group && original === undefined) ? (["ungroup"] as const) : []),
    ...(others.length === 0 && first.element.group && !first.holdsComponent && !originalAround(layers, first.id) ? (["register"] as const) : []),
    ...(detachable(layers, ids).length > 0 ? (["detach"] as const) : []),
    ...(movable("front") ? (["forward"] as const) : []),
    ...(movable("behind") ? (["backward"] as const) : []),
    "hide",
    "lock",
    "delete",
  ];
}

export const editable = (layers: Layers, ids: string[]): string[] => ids.filter((id) => layers.get(id)?.fixed === false);

export const marked = (layers: Layers, ids: string[]): string[] =>
  ids.length === 1 && layers.get(ids[0]!)?.original !== undefined ? ids : editable(layers, ids);

export function targetsIn(layers: Layers, ids: string[]): string[] {
  const wanted = new Set(ids);
  return ids.filter((id) => {
    const layer = layers.get(id);
    return !layer || (!layer.fixed && !layer.within.some((above) => wanted.has(above)));
  });
}

export function menuTargets(layers: Layers, ids: string[]): string[] {
  const targets = targetsIn(layers, ids);
  return targets.length > 0 ? targets : ids;
}

export function detachable(layers: Layers, ids: string[]): string[] {
  const chosen = editable(layers, ids);
  return chosen.every((id) => layers.get(id)!.element.instance) ? chosen : [];
}

type Made = ReadonlyMap<string, string[]>;

export const forgetArrived = (made: Map<string, string[]>, layers: Layers) => made.forEach((_, id) => layers.has(id) && made.delete(id));

type Shown = { page: string | undefined; layers: Layers };

export function regrouped(before: Shown, { page, layers }: Shown, selected: string[], made: Made = new Map()): string[] {
  if (before.page !== page) return selected;
  const groupOf = (id: string) => layers.get(id)?.within.find((above) => !before.layers.has(above) && !made.has(above) && layers.get(above)!.element.group);
  return selected.some(groupOf) ? [...new Set(selected.map((id) => groupOf(id) ?? id))] : selected;
}

export const ungrouped = (layers: Layers, ids: string[], made: Made = new Map()): string[] =>
  ids.flatMap((id) => {
    const layer = layers.get(id);
    if (!layer) return made.get(id) ?? [id];
    const { element, original } = layer;
    return element.group && original === undefined ? (element.children ?? []) : [id];
  });
