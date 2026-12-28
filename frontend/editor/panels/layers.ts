import type { Contents, Element, Page } from "../../render/document.ts";
import { around, cornersOf, type Node, type Rect } from "../../render/scene.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";
import { drawnIn, encloses, flows, holds, isInSight, isScreen, movedBy, outermost, overlap, type Piece, type Point, showsIn } from "../tools/selection.ts";

export type Fix = "unlock" | "show";

export type Layer = {
  id: string;
  element: Element;
  within: string[];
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
  const visit = (ids: string[], within: string[], above: { locked: boolean; hidden: boolean }) => {
    const rows = ids.map((id, index) => ({ id, index }));
    for (const { id, index } of flows(document.elements![within.at(-1) ?? ""]) ? rows : rows.reverse()) {
      const element = document.elements![id]!;
      const covered = above.locked || above.hidden;
      layers.set(id, {
        id,
        element,
        within,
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

export const pulled = (press: RowPress, { buttons, clientY }: { buttons: number; clientY: number }, at: number): RowPress | undefined =>
  buttons & 1 ? { ...press, at, moved: press.moved || Math.abs(clientY - press.from) >= SMALLEST_DRAG } : undefined;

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

function pull(start: number, length: number, from: number, size: number): number {
  const [least, most] = [from - start, from + size - start - length].sort((a, b) => a - b) as [number, number];
  return least > 0 ? Math.ceil(least) : most < 0 ? Math.floor(most) : 0;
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

export function shiftsInto(layers: Layers, pieces: Piece[], ids: string[], { parent, before }: Pick<Drop, "parent" | "before">): { [id: string]: Point } {
  const path = parent === undefined ? [] : [...layers.get(parent)!.within, parent];
  const { room, clip, shape } = roomIn(layers, path);
  if (!room || flows(layers.get(parent!)!.element)) return {};
  const isShown = shape && shownOn(shape);
  const [drawn, whole] = [drawnIn(pieces), drawnIn(pieces, true)];
  const entering = outermost(pieces, ids).filter((id) => drawn.has(id) && holderIn(layers, layers.get(id)!.within) !== holderIn(layers, path));
  const isIn = ({ node, within }: Piece, id?: string) => id !== undefined && (node.id === id || within.includes(id));
  const others = pieces.filter((piece) => piece.node.type !== "group" && !entering.some((id) => isIn(piece, id)));
  const next = others.findIndex((piece) => isIn(piece, before));
  const at = next < 0 ? others.map((piece) => isIn(piece, parent)).lastIndexOf(true) + 1 || others.length : next;
  const seenIn = (some: Piece[]): Rect[] => some.filter(isInSight).map(({ seen }) => seen);
  const [back, fore] = [seenIn(others.slice(0, at)), seenIn(others.slice(at))];
  const placed = new Map<string, Rect[]>();
  const still = { x: 0, y: 0 };

  const place = (ids: string[], beside?: Point): { by: Point; kept: string[] } => {
    const order = entering.indexOf(ids[0]!);
    const settled = (some: string[]) => some.flatMap((id) => placed.get(id) ?? []);
    const [behind, front] = [[...back, ...settled(entering.slice(0, order))], [...fore, ...settled(entering.slice(order))]];
    const own = ids.flatMap((id) => drawn.get(id)!);
    const box = around(ids.flatMap((id) => whole.get(id)!))!;
    const fits = box.width <= room.width && box.height <= room.height;
    const moved = (nodes: Node[], by: Point) => nodes.map((node) => movedBy(node, { dx: by.x, dy: by.y }));
    const isSeen = (nodes: Node[], range: Rect, by: Point) => moved(nodes, by).some((node) => showsIn(range, node));
    const enters = (by: Point) => isSeen(own, room, by) && (!isShown || moved(own, by).some(isShown));
    const shows = (id: string, by: Point) => !clip || isSeen(drawn.get(id)!, clip, by);
    const parts = (nodes: Node[], by: Point): Rect[] => moved(nodes, by).flatMap((node) => (!clip ? node : showsIn(clip, node) ? overlap(node, clip) : []));
    const isCovered = (part: Rect) => front.some((other) => encloses(other, part));
    const hides = (id: string, by: Point) => parts(whole.get(id)!, by).some((part) => behind.some((other) => encloses(part, other)) || isCovered(part));
    const settle = (by: Point, kept = ids) => {
      for (const id of kept) placed.set(id, parts(whole.get(id)!, by));
      return { by, kept };
    };
    if (enters(still) && ids.every((id) => shows(id, still))) return settle(still);

    const spotsOf = (shaped: boolean) => [fits ? box : around(own)!, own[0]!].flatMap((box) => spotsIn(room, clip, box, shaped)).concat(clip ? spotsIn(clip, clip, box) : []);
    const plain = spotsOf(false);
    const spots = shape && !plain.some(enters) ? spotsOf(true) : plain;
    const far = (by: Point) => (beside ? Math.hypot(by.x - beside.x, by.y - beside.y) : 0);
    const unique = [...new Map([beside ?? still, ...spots].map((by) => [`${by.x},${by.y}`, by])).values()].sort((a, b) => far(a) - far(b));
    const tries = unique.filter(enters).map((by) => ({ by, kept: ids.filter((id) => !parts(drawn.get(id)!, by).every(isCovered)) }));
    const uncut = (by: Point) => ids.filter((id) => !clip || moved(whole.get(id)!, by).every((node) => encloses(clip, node)));
    const best = mostOf(mostOf(tries, ({ kept }) => kept.length), ({ by }) => uncut(by).length);
    const free = best.find(({ by, kept }) => kept.length > 0 && !kept.some((id) => hides(id, by)));
    if (ids.length === 1) return settle(free?.by ?? unique.find((by) => shows(ids[0]!, by)) ?? still);
    const { by, kept } = free ?? best[0] ?? { by: still, kept: [] };
    return settle(by, kept);
  };
  if (entering.length === 0) return {};
  const { by, kept } = place(entering);
  return Object.fromEntries(entering.map((id) => [id, kept.includes(id) ? by : place([id], by).by]));
}

export type Action = "rename" | "duplicate" | "group" | "ungroup" | "register" | "detach" | "forward" | "backward" | "hide" | "lock" | "delete" | Fix;

const holdsInstance = (layers: Layers, id: string) => [...layers.values()].some(({ element, within }) => element.instance && within.includes(id));

export function actionsOf(layers: Layers, ids: string[], inOriginal = false): Action[] {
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
    ...(chosen.some(({ element }) => element.group) ? (["ungroup"] as const) : []),
    ...(others.length === 0 && first.element.group && !inOriginal && !holdsInstance(layers, first.id) ? (["register"] as const) : []),
    ...(detachable(layers, ids).length > 0 ? (["detach"] as const) : []),
    ...(movable("front") ? (["forward"] as const) : []),
    ...(movable("behind") ? (["backward"] as const) : []),
    "hide",
    "lock",
    "delete",
  ];
}

export const editable = (layers: Layers, ids: string[]): string[] => ids.filter((id) => layers.get(id)?.fixed === false);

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

export function regrouped(before: Layers, layers: Layers, selected: string[]): string[] {
  const groupOf = (id: string) => layers.get(id)?.within.find((above) => !before.has(above) && layers.get(above)!.element.group);
  return selected.some(groupOf) ? [...new Set(selected.map((id) => groupOf(id) ?? id))] : selected;
}

export const ungrouped = (layers: Layers, ids: string[]): string[] =>
  ids.flatMap((id) => {
    const element = layers.get(id)?.element;
    return element?.group ? (element.children ?? []) : [id];
  });
