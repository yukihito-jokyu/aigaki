import type { Contents, Element } from "../../render/document.ts";
import { type LaidOut, laidOut } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import { isFlat, type PathShape, tidy } from "../../render/path.ts";
import type { Node, Rect } from "../../render/scene.ts";
import { toDocument, type View } from "../canvas/view.ts";
import { type Arrangement, type Distance, distancesOf, type Resized, shifted, snap, type Snapped, type Stops, stopsOf } from "./alignment.ts";
import { pageOf, SMALLEST_DRAG, type Tool } from "./frames.ts";
import { holdsComponent, isInOriginal, originalsIn } from "./originals.ts";
import { cents, sized } from "./pictures.ts";
import { boxesOf, boxOf, chosenOf, type Corner, drawnIn, elementAt, enclosed, flows, groupAround, holdersAt, isAt, isCovered, isScreen, laidIn, meets, modeIn, movable, movedBy, outermost, overlap, type Outline, outlinesOf, painted, paintedAbove, paints, type Piece, piecesAt, piecesOf, type Point, pull, ratioOf, sizeOf, targetsOf, toggled, unitsIn } from "./selection.ts";
import { type Drawn, drawnElement, type Placing } from "./shapes.ts";
import { applied } from "./texts.ts";
import { draggedInVain } from "./unmovable.ts";

export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | ({ kind: "place" } & Placing)
  | { kind: "write" }
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; grabbed: string; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

type Drag = Pick<Press, "from" | "to" | "moved">;

export type Held<P extends Drag = Press> = { press: P; cursor: Point };

type Moving = Extract<Press, { kind: "move" }>;
type Destination = { into: string; changes: boolean };

export type Rects = { [id: string]: Partial<Rect> & { rising?: boolean; path?: PathShape; into?: string; autoWidth?: boolean; widthBy?: string; heightBy?: string } };

export type Released =
  | { select: string[]; stuck?: string[] }
  | { place: Drawn | undefined }
  | { write: Point }
  | { move: { ids: string[]; dx: number; dy: number }; rects: Rects; stuck?: string[] }
  | { resize: Rects };

const HANDLE_REACH = 6;
// isAt は右と下の端を外とみなすので、端にある中心を、この割合だけ内側で調べる。
const INWARD = 1e-9;

export function handleAt(pieces: Piece[], outlines: Outline[], at: Point, zoom: number): Handle | undefined {
  const touched = piecesAt(pieces, at, zoom);
  const unitOf = unitsIn(pieces, outlines.map(({ id }) => id));
  const under = new Set([...touched.map(unitOf), groupAround(pieces, at, outlines.map(({ id }) => id), zoom)]);
  const front = touched.slice(-1).map((piece) => pieces.find(({ node }) => node.type === "group" && node.id === unitOf(piece)) ?? piece);
  const pressed = [...outlines.filter(({ id }) => under.has(id)), ...front.map(({ node }) => node)];
  const sideOf = (outline: Outline | Piece["node"], side: "width" | "height") =>
    "ends" in outline || outline[side] === 0 ? Math.hypot(outline.width, outline.height) : outline[side];
  const reach = (side: "width" | "height") => Math.min(HANDLE_REACH, ...pressed.map((outline) => (sideOf(outline, side) * zoom) / 2 - HANDLE_REACH));
  const [reachX, reachY] = [reach("width"), reach("height")];
  const [nearest] = outlines
    .flatMap(({ id, x, y, width, height, handles }) =>
      handles.map((corner) => ({
        id,
        corner,
        dx: Math.abs(at.x - (corner.includes("w") ? x : x + width)) * zoom,
        dy: Math.abs(at.y - (corner.includes("n") ? y : y + height)) * zoom,
      })),
    )
    .filter(({ dx, dy }) => dx < reachX && dy < reachY)
    .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
  return nearest && { id: nearest.id, corner: nearest.corner };
}

export const cornerShown = (tool: Tool, press: Press | undefined, hovered: Corner | undefined): Corner | undefined =>
  press?.kind === "resize" ? press.corner : tool === "select" ? hovered : undefined;

export function pressAt(
  tool: Exclude<Tool, "pen" | "pencil">,
  at: Point,
  pieces: Piece[],
  selected: string[],
  shift: boolean,
  handle: Handle | undefined,
  zoom: number,
): Press {
  const start = { from: at, to: at, moved: false };
  if (tool === "text") return { ...start, kind: "write" };
  if (tool !== "select") return { ...start, kind: "place", tool };
  if (handle) return { ...start, kind: "resize", ...handle };
  const pressed = groupAround(pieces, at, selected, zoom) ?? elementAt(pieces, at, zoom, unitsIn(pieces, selected));
  if (!pressed) return { ...start, kind: "area", kept: shift ? selected : [] };
  const added = selected.includes(pressed) ? selected : [...(shift ? selected : []), pressed];
  return { ...start, kind: "move", ids: added, grabbed: pressed, clicked: shift ? toggled(selected, pressed) : [pressed] };
}

export function pressedAgain<P extends Press>(
  press: P | undefined,
  pieces: Piece[],
  { detail, shiftKey }: { detail: number; shiftKey: boolean },
  zoom: number,
): P | undefined {
  if (press?.kind !== "move" || shiftKey || detail % 2 === 1) return press;
  const { from, clicked } = press;
  return { ...press, clicked: [groupAround(pieces, from, clicked, zoom) ?? elementAt(pieces, from, zoom, unitsIn(pieces, clicked, true))!] };
}

export function dragTo<P extends Drag>(press: P, to: Point, zoom: number): P {
  const distance = Math.max(Math.abs(to.x - press.from.x), Math.abs(to.y - press.from.y));
  return { ...press, to, moved: press.moved || distance * zoom >= SMALLEST_DRAG };
}

export function cursorTo<P extends Drag>({ press, cursor }: Held<P>, to: Point): Held<P> {
  const { moved } = dragTo({ ...press, from: cursor }, to, 1);
  return moved ? { press: { ...press, moved }, cursor: to } : { press, cursor };
}

export const dragInView = <P extends Drag>({ press, cursor }: Held<P>, view: View): P => (press.moved ? dragTo(press, toDocument(view, cursor), view.zoom) : press);

const distanceOf = ({ from, to }: Press): Distance => ({ dx: Math.round(to.x - from.x), dy: Math.round(to.y - from.y) });

function follows({ elements }: Contents, id: string, by: "widthBy" | "heightBy"): boolean {
  const hugs = (element: Element | undefined) => element?.[by] === "hug" || (by === "widthBy" && !!element?.text?.autoWidth);
  const holdsHug = (element: Element): boolean => (element.children ?? []).some((child) => hugs(elements![child]) || holdsHug(elements![child]!));
  const element = elements?.[id];
  return element?.group ? holdsHug(element) : hugs(element) || element?.[by] === "fill";
}

export function snapped(press: Press, stops: Stops | undefined, zoom: number, document: Contents): Snapped {
  const { dx, dy } = distanceOf(press);
  if (press.kind === "resize") {
    const isStill = (axis: "x" | "y", by: "widthBy" | "heightBy") => Math.abs(press.to[axis] - press.from[axis]) * zoom < SMALLEST_DRAG && follows(document, press.id, by);
    return { dx: isStill("x", "widthBy") ? 0 : dx, dy: isStill("y", "heightBy") ? 0 : dy, guides: [] };
  }
  if (!stops || !press.moved) return { dx, dy, guides: [] };
  return snap(stops, press.to.x - press.from.x, press.to.y - press.from.y, zoom);
}

function resized({ x, y, width, height }: Rect, { path }: Element, corner: Corner, dx: number, dy: number, node: Piece["node"], ratio: Size | null | undefined): Partial<Rect> {
  const west = width === 0 ? dx < 0 : corner.includes("w");
  const north = height === 0 ? dy < 0 : corner.includes("n");
  const left = Math.min(dx, width - leastOf(width));
  const top = Math.min(dy, height - leastOf(height));
  if (ratio) {
    const free = { width: Math.max(leastOf(width), west ? width - dx : width + dx), height: Math.max(leastOf(height), north ? height - dy : height + dy) };
    const times = (side: keyof Size) => (ratio[side] === 0 ? 0 : free[side] / ratio[side]);
    const side = times("width") > times("height") ? "width" : "height";
    const round = node.type === "group" ? tidy : cents;
    const size = { width, height, ...sized(ratio, side, free[side], round) };
    return { ...size, ...(west && { x: round(x + width - size.width) }), ...(north && { y: round(y + height - size.height) }) };
  }
  return {
    ...(path && isFlat(path, "width") ? {} : dx === 0 ? {} : west ? { x: x + left, width: width - left } : { width: Math.max(leastOf(width), width + dx) }),
    ...(path && isFlat(path, "height") ? {} : dy === 0 ? {} : north ? { y: y + top, height: height - top } : { height: Math.max(leastOf(height), height + dy) }),
  };
}

function stretched(start: number, size: number, fromStart: boolean, by: number) {
  const next = fromStart ? size - by : size + by;
  const kept = fromStart ? start + size : start;
  return { start: next < 0 === fromStart ? kept : fromStart ? start + by : start + next, size: Math.abs(next), over: next < 0 };
}

function relined({ x, y, width, height }: Rect, rising: boolean, corner: Corner, dx: number, dy: number) {
  const across = stretched(x, width, corner.includes("w"), dx);
  const down = stretched(y, height, corner.includes("n"), dy);
  return { ...(dx !== 0 && { x: across.start, width: across.size }), ...(dy !== 0 && { y: down.start, height: down.size }), rising: rising !== (across.over !== down.over) };
}

type Size = Pick<Rect, "width" | "height">;

const leastOf = (size: number) => Math.min(1, size);

const AXES = [["x", "width", "widthBy"], ["y", "height", "heightBy"]] as const;

export const fixed = ({ width, height }: Pick<Rect, "width" | "height">, rect: Rects[string]): Rects[string] => ({
  ...rect,
  ...(rect.width !== undefined && rect.width !== width && { widthBy: "" }),
  ...(rect.height !== undefined && rect.height !== height && { heightBy: "" }),
});

export function reshaped(document: Contents, pieces: Piece[], changes: Rects): Rects {
  const rects: Rects = {};
  const add = (id: string, rect: Rects[string]) => {
    rects[id] = { ...rects[id], ...rect };
  };
  const nodes = new Map(pieces.map(({ node }) => [node.id, node]));
  for (const [id, node] of nodes) {
    const change = changes[id];
    if (!change) continue;
    if (node.type !== "group") {
      add(id, fixed(document.elements![id]!, change));
      continue;
    }
    const { x: _x, y: _y, width: _width, height: _height, ...rest } = change;
    add(id, rest);
    const times = (side: keyof Size, length = 0) => (node[side] === 0 ? 0 : Math.max(leastOf(node[side]), length) / node[side]);
    const isAsked = (side: keyof Size) => change[side] !== undefined && node[side] !== 0;
    const both = ratioOf(document, node) && (isAsked("width") || isAsked("height")) ? Math.max(times("width", change.width), times("height", change.height)) : undefined;
    for (const [start, side, by] of AXES) {
      const offset = node[start] - node.origin[start];
      if (change[start] !== undefined) add(id, { [start]: tidy(change[start] - offset) });
      const ratio = both ?? (isAsked(side) ? times(side, change[side]) : 1);
      if (ratio === 1) continue;
      const scale = (parent: string, fixed: number) => {
        for (const child of document.elements![parent]!.children ?? []) {
          const element = document.elements![child]!;
          add(child, { [start]: tidy(fixed + (element[start] - fixed) * ratio) });
          if (side === "width" || !element.text) add(child, { [side]: tidy(element[side] * ratio), ...(element[by] === "hug" && { [by]: "" }) });
          scale(child, 0);
        }
      };
      scale(id, offset);
    }
  }
  return rects;
}

const isFrame = ({ node }: Piece) => node.type === "frame";

const parentsIn = ({ elements }: Contents) =>
  new Map(Object.entries(elements ?? {}).flatMap(([id, element]) => (element!.children ?? []).map((child) => [child, id] as const)));

function isNear(parts: Piece[]): (piece: Piece) => boolean {
  const nodes = parts.map(({ node }) => node);
  const [left, right] = [Math.min(...nodes.map(({ x }) => x)), Math.max(...nodes.map(({ x, width }) => x + width))];
  const [top, bottom] = [Math.min(...nodes.map(({ y }) => y)), Math.max(...nodes.map(({ y, height }) => y + height))];
  return ({ seen }) => seen.x <= right && seen.x + seen.width >= left && seen.y <= bottom && seen.y + seen.height >= top;
}

function grabbedIn(pieces: Piece[], ids: string[], id: string): Piece[] {
  const pressed = pieces.find(({ node }) => node.id === id);
  const grabbed = pressed && [...pressed.within, pressed.node.id].find((id) => ids.includes(id));
  return pieces.filter(({ node }) => node.id === grabbed);
}

function destinationsAfter(press: Moving, by: Distance, document: Contents, pieces: Piece[]) {
  const { from, to, ids } = press;
  const grabbed = grabbedIn(pieces, ids, press.grabbed);
  const carried = new Set(ids);
  const isCarried = ({ node, within }: Piece) => [...within, node.id].some((id) => carried.has(id));
  const holding = grabbed[0]?.within ?? [];
  const inFrontAt = (at: Point) => {
    const under = holdersAt(pieces, at).filter((piece) => !isCarried(piece));
    return under.slice(Math.max(-1, ...holding.map((id) => under.findIndex(({ node }) => node.id === id))) + 1);
  };

  const overlapped = inFrontAt(from);
  const overlappedFrames = new Set(overlapped.filter(isFrame).map(({ node }) => node.id));
  const wasUnder = (holder: Piece) => overlapped.includes(holder) && [...holder.within, holder.node.id].some((id) => overlappedFrames.has(id));

  const framed = new Set(pieces.filter((piece) => isFrame(piece) && isCarried(piece)).map(({ node }) => node.id));
  const boxes = outlinesOf(document, pieces, ids, false);
  const fits = (shape: Piece) => boxes.every((box) => sizeOf(box) < sizeOf(shape.node));
  const hasScreen = pieces.some(({ node, within }) => carried.has(node.id) && isScreen(document.elements![node.id]!, within));

  const roots = outermost(pieces, ids);
  const dropped = new Map(roots.map((id) => [id, [] as (Piece & { node: Node })[]]));
  for (const piece of pieces) {
    const root = [...piece.within, piece.node.id].find((id) => dropped.has(id));
    if (root && piece.node.type !== "group" && !piece.within.some((id) => framed.has(id))) dropped.get(root)!.push({ ...piece, node: movedBy(piece.node, by) });
  }

  const entered = new Map(roots.map((id) => [id, [] as string[]]));
  const destination = destinationsOf(press, by, grabbed, document, pieces);
  const layers = new Map(pieces.map(({ node }, index) => [node.id, index]));
  const endsBehind = (shape: Piece, into: string) => into !== "" && !shape.within.includes(into) && layers.get(into)! < layers.get(shape.node.id)!;
  const endsInside = (shape: Piece, into: string) => into === shape.node.id || pieces[layers.get(into)!]?.within.includes(shape.node.id);
  const entering = (shape: Piece): string[] => {
    if (isFrame(shape)) return isCovered(shape, to, carried) ? [] : roots;
    if (hasScreen || !fits(shape)) return [];
    const above = paintedAbove(pieces, shape).filter((piece) => !isCarried(piece));
    const joins = (id: string, holder = shape) => {
      const { into, changes } = destination(id, [...entered.get(id)!, holder.node.id]);
      return changes && into === holder.node.id;
    };
    const later = inFrontAt(to).filter((holder) => !isFrame(holder) && fits(holder) && !wasUnder(holder) && layers.get(holder.node.id)! > layers.get(shape.node.id)! && !holder.within.includes(shape.node.id));
    const isHidden = (id: string) => {
      const near = above.filter(isNear(dropped.get(id)!));
      return dropped.get(id)!.some(({ node }) => near.some((piece) => meets(piece, node)));
    };
    return roots.filter((id) => {
      const { into: next, changes } = destination(id, entered.get(id)!);
      const into = changes ? next : id;
      const enters = endsBehind(shape, into) || (joins(id) && !isHidden(id));
      const endsOutside = (!enters && !endsInside(shape, into)) || later.some((holder) => joins(id, holder));
      if (endsOutside) above.push(...dropped.get(id)!.filter(paints).map((piece) => ({ ...piece, seen: painted(piece.node) })));
      return enters;
    });
  };

  for (const holder of inFrontAt(to)) {
    if (!wasUnder(holder)) for (const id of entering(holder)) entered.get(id)!.push(holder.node.id);
  }
  return (id: string) => destination(id, entered.get(id)!);
}

function destinationsOf({ from, to }: Press, by: Distance, grabbed: Piece[], document: Contents, pieces: Piece[]) {
  const originals = originalsIn(document);
  const parts = new Map<string, Piece[]>();
  for (const piece of pieces) parts.set(piece.node.id, [...(parts.get(piece.node.id) ?? []), piece]);
  const holder = (id: string) => parts.get(id)![0]!;
  const drawn = drawnIn(pieces);
  return (id: string, entered: string[]): Destination => {
    const own = drawn.get(id);
    const within = holder(id).within.filter((id) => parts.get(id)?.[0]!.holds);
    const shows = (into: string) => own?.some((node) => meets(holder(into), movedBy(node, by)));
    const wasApart = (parent: string) => holder(parent).node.type !== "frame" && !own?.some((node) => meets(holder(parent), node));
    const kept = within.reduce<string | undefined>((outer, parent, index) => {
      const cursorLeft = isAt(holder(parent), from) && !isAt(holder(parent), to);
      const stays = !own || shows(parent) || (wasApart(parent) && outer === within[index - 1]);
      return !cursorLeft && stays ? parent : outer;
    }, undefined);
    const now = within.at(-1);
    const parent = holder(id).within.at(-1);
    const isBeside = (into: string) => !!parent && !!parts.get(parent)?.[0]!.flows && holder(into).within.includes(parent);
    const isBarred = (into: string) => isInOriginal(originals, holder(into).within) && holdsComponent(document, originals, id);
    const follows = id === grabbed[0]?.node.id || kept !== now || !now || isAt(holder(now), from);
    const next = follows ? entered.filter((into) => shows(into) && !isBeside(into) && !isBarred(into)).at(-1) : undefined;
    const into = next && !(kept && holder(kept).within.includes(next)) ? next : kept;
    return { into: into ?? "", changes: into !== now };
  };
}

type Landing = { ids: string[]; into: string[] };

export function landingOf(press: Press, document: Contents, pieces: Piece[]): Landing | undefined {
  if (press.kind !== "move") return undefined;
  const destination = destinationsAfter(press, distanceOf(press), document, pieces);
  const flowing = laidIn(document);
  const landed = outermost(pieces, press.ids).map((id) => ({ id, ...destination(id) }));
  return {
    ids: landed.filter(({ id, changes }) => changes || !flowing.has(id)).map(({ id }) => id),
    into: [...new Set(landed.map(({ into }) => into))].filter((id) => !flows(document.elements![id])),
  };
}

export function holdersOf(press: Press | undefined, drawn: Piece[]): Piece["node"][] {
  if (press?.kind !== "move" || !press.moved) return [];
  const moved = new Set(outermost(drawn, press.ids));
  const holders = new Map(drawn.filter(({ holds }) => holds).map(({ node }) => [node.id, node]));
  return [...new Set(drawn.flatMap(({ node, within }) => (moved.has(node.id) ? within.flatMap((id) => holders.get(id) ?? []).slice(-1) : [])))];
}

function keptIn(pieces: Piece[]) {
  const known = new Map([...pieces].reverse().map((piece) => [piece.node.id, piece]));
  return (id: string, stays: (holder: Piece) => boolean): Destination => {
    const holders = known.get(id)!.within.flatMap((id) => (known.get(id)?.holds ? known.get(id)! : []));
    const cut = holders.findIndex((holder) => isFrame(holder) && !stays(holder));
    const uncut = cut < 0 ? holders : holders.slice(0, cut);
    const kept = uncut.filter(stays).at(-1);
    const into = kept?.flows ? uncut.at(-1) : kept;
    return { into: into?.node.id ?? "", changes: into !== holders.at(-1) };
  };
}

const middleOf = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 });

function destinationsInSight(pieces: Piece[]) {
  const boxes = boxesOf(pieces);
  const drawnOf = drawnIn(pieces);
  const innermost = keptIn(pieces);
  return (id: string, by: Distance): Destination => {
    const from = middleOf(boxes.get(id)!);
    const drawn = drawnOf.get(id);
    const isCentered = (holder: Piece, at: Point) => {
      const inward = middleOf(holder.seen);
      return isAt(holder, { x: at.x + (inward.x - at.x) * INWARD, y: at.y + (inward.y - at.y) * INWARD });
    };
    const shows = (holder: Piece) => !drawn || drawn.some((node) => meets(holder, movedBy(node, by)));
    const stays = (holder: Piece) =>
      (isCentered(holder, { x: from.x + by.dx, y: from.y + by.dy }) || !isCentered(holder, from)) && shows(holder);
    return innermost(id, stays);
  };
}

type Shown = { node: Node; seen: Rect };
const shownOf = (node: Node, clip = painted(node)): Shown => ({ node, seen: overlap(painted(node), clip) });
const overlaps = (a: Shown, b: Shown) => meets({ ...a, seen: overlap(a.seen, b.seen) }, b.node);

function movedRects(document: Contents, pieces: Piece[], moves: (Distance & Destination & { id: string })[]): Rects {
  const element = (id: string) => document.elements![id]!;
  const parents = parentsIn(document);
  const flowing = laidIn(document);
  const originOf = (id: string | undefined) => {
    const at = { x: 0, y: 0 };
    for (let next = id; next; next = parents.get(next)) {
      at.x += element(next).x;
      at.y += element(next).y;
    }
    return at;
  };
  const drawn = drawnIn(pieces, true);
  const clips = new Map<Piece["node"], Rect | undefined>(pieces.map(({ node, clip }) => [node, clip]));
  const brought = new Map<string, { was: Shown; now: Shown }[]>();
  const carried = moves.flatMap(({ id, dx, dy, ...destination }): [string, Rects[string]][] => {
    const at = { x: shifted(element(id).x, dx), y: shifted(element(id).y, dy) };
    const parent = parents.get(id) ?? "";
    if (!destination.changes && flowing.has(id)) return [];
    const into = destination.changes ? destination.into : parent;
    const behind = brought.get(into) ?? [];
    const own = (drawn.get(id) ?? []).map((node) => ({ was: shownOf(node, clips.get(node)), now: shownOf(movedBy(node, { dx, dy })) }));
    const isOver = () => own.some(({ was, now }) => behind.some((piece) => overlaps(piece.was, was) && overlaps(piece.now, now)));
    if (!destination.changes && !isOver()) return dx || dy ? [[id, at]] : [];
    brought.set(into, [...behind, ...own]);
    const [was, now] = [originOf(parent), originOf(into)];
    return [[id, { x: shifted(at.x, was.x - now.x), y: shifted(at.y, was.y - now.y), into, ...unstretched(element(id)) }]];
  });
  return Object.fromEntries(carried);
}

const unstretched = ({ widthBy, heightBy }: Element) => ({ ...(widthBy === "fill" && { widthBy: "" }), ...(heightBy === "fill" && { heightBy: "" }) });

function placesIn(pieces: Piece[]) {
  const drawn = drawnIn(pieces);
  const known = new Map(pieces.map((piece) => [piece.node.id, piece]));
  const innermost = keptIn(pieces);
  const shows = (id: string) => (holder: Piece) => !drawn.has(id) || drawn.get(id)!.some((node) => meets(holder, node));
  return {
    isShown: (id: string) => drawn.has(id) && known.get(id)!.within.flatMap((holder) => known.get(holder) ?? []).filter(isFrame).every(shows(id)),
    kept: (id: string) => innermost(id, shows(id)),
  };
}

// 並びでない所の、違うモードの親へ移る要素。ほかの要素は、親が変わっても大きさが変わらない。
function resizing(document: Contents, pieces: Piece[], rects: Rects): string[] {
  const paths = new Map(pieces.map(({ node, within }) => [node.id, within]));
  const page = document.pages![pageAround(document, pieces)];
  const modeAt = (path: string[]) => modeIn(document, page, path);
  return Object.keys(rects).filter((id) => {
    const { into } = rects[id]!;
    const path = paths.get(id);
    return into !== undefined && !!path && !flows(document.elements![into]) && modeAt(path) !== modeAt(into ? [...paths.get(into)!, into] : []);
  });
}

const pageAround = (document: Contents, pieces: Piece[]) => document.pages!.findIndex(({ children }) => children?.includes(pieces[0]!.node.id));

function piecesAround(document: LaidOut, page: number, ids: Set<string>): Piece[] {
  const ways: Contents["elements"] = {};
  const leading = (children: string[] | null): string[] =>
    (children ?? []).filter((id) => {
      if (ids.has(id)) return true;
      const inside = leading(document.elements![id]!.children);
      if (inside.length > 0) ways[id] = { ...document.elements![id]!, children: inside };
      return inside.length > 0;
    });
  const { children, ...rest } = document.pages![page]!;
  const roots = leading(children);
  return piecesOf({ ...document, elements: { ...document.elements, ...ways } }, { ...rest, children: roots });
}

const laidAfter = (document: LaidOut, engine?: Engine) => (rects: Rects): LaidOut => laidOut(withRects(document, rects), engine);

function withLost(document: LaidOut, pieces: Piece[], rects: Rects, after: (rects: Rects) => LaidOut): Rects {
  const element = (id: string) => document.elements![id]!;
  const parents = parentsIn(document);
  const entered = resizing(document, pieces, rects);
  const isCarrying = ({ node: { id }, within }: Piece) => {
    const parent = rects[id] && (rects[id].into ?? parents.get(id));
    return parent !== undefined && !flows(element(parent)) && !isScreen(element(id), within) && !!element(id).children?.length;
  };
  const moved = new Set(pieces.filter(isCarrying).map(({ node }) => node.id));
  if (moved.size === 0 && entered.length === 0) return rects;
  const next = after(rects);
  const page = pageAround(document, pieces);
  const changed = new Set(Object.keys(rects));
  const shown = piecesAround(next, page, changed);
  const [before, now] = [placesIn(piecesAround(document, page, changed)), placesIn(shown)];
  // 中身がすべて外へ出たグループは、出す先が変わらない。除かないと、いつまでも繰り返す。
  const isLost = (id: string) => before.isShown(id) && !now.isShown(id) && now.kept(id).changes;
  const lostIn = (parent: string): string[] =>
    (element(parent).children ?? []).flatMap((id) => {
      if (moved.has(id) || rects[id]?.into !== undefined) return [];
      if (!isLost(id)) return lostIn(id);
      return element(parent).group || flows(element(parent)) ? [] : [id];
    });
  const strayed = new Set(entered.filter(isLost));
  const lost = new Map(Object.keys(rects).map((id) => [id, strayed.has(id) ? [id] : moved.has(id) ? lostIn(id) : []] as const).filter(([, ids]) => ids.length > 0));
  if (lost.size === 0) return rects;
  const out = (id: string) => (lost.has(id) ? movedRects(next, shown, lost.get(id)!.map((id) => ({ id, dx: 0, dy: 0, ...now.kept(id) }))) : {});
  const found: Rects = Object.fromEntries(
    Object.entries(rects).flatMap(([id, rect]) => {
      const { [id]: again, ...inside } = out(id);
      return [[id, { ...rect, ...again }], ...Object.entries(inside)];
    }),
  );
  return withLost(document, pieces, found, after);
}

export function arranged(document: LaidOut, pieces: Piece[], selected: string[], arrangement: Arrangement, engine?: Engine): Rects {
  const destination = destinationsInSight(pieces);
  const ids = movable(document, pieces, selected);
  const moves = new Map(distancesOf(pieces, ids, arrangement).map((move) => [move.id, { ...move, ...destination(move.id, move) }]));
  return withLost(document, pieces, movedRects(document, pieces, ids.map((id) => moves.get(id) ?? { id, dx: 0, dy: 0, into: "", changes: false })), laidAfter(document, engine));
}

export const positioned = (document: LaidOut, pageId: string | undefined, changes: Rects, engine?: Engine): Rects =>
  withLost(document, piecesOf(document, pageOf(document, pageId)), placedAt(document, pageId, changes, engine), laidAfter(document, engine));

function placedAt(document: LaidOut, pageId: string | undefined, changes: Rects, engine?: Engine): Rects {
  const page = pageOf(document, pageId);
  const pieces = piecesOf(document, page);
  const flowing = laidIn(document);
  const ids = Object.keys(changes).filter((id) => !flowing.has(id));
  const changesOf = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, changes[id]!]));
  const outer = new Set(outermost(pieces, ids));
  if (outer.size === 0) return changesOf(ids);
  const nodes = new Map(pieces.map(({ node }) => [node.id, node]));
  const destination = destinationsInSight(pieces);
  const moves = chosenOf(document, page, pieces, [...outer]).map((shown) => {
    const { id } = shown;
    const box = boxOf(document, id, nodes.get(id)!);
    const { x = shown.x, y = shown.y } = changes[id]!;
    const by = { dx: x === shown.x ? 0 : shifted(0, x - box.x), dy: y === shown.y ? 0 : shifted(0, y - box.y) };
    return { id, ...by, ...(by.dx === 0 && by.dy === 0 ? { into: "", changes: false } : destination(id, by)) };
  });
  const rects = movedRects(document, pieces, moves);
  const inner = ids.filter((id) => !outer.has(id));
  return inner.length === 0 ? rects : { ...rects, ...placedAt(laidAfter(document, engine)(rects), pageId, changesOf(inner), engine) };
}

function carriedRects(press: Moving, by: Distance, document: LaidOut, pieces: Piece[]): Rects {
  const destination = destinationsAfter(press, by, document, pieces);
  return movedRects(document, pieces, outermost(pieces, press.ids).map((id) => ({ id, ...by, ...destination(id) })));
}

// 移した先のモードで大きさが変わっても、つかんだ要素がカーソルから外れないように、slip だけ余分に動かす。
function resizedBy(press: Moving, document: LaidOut, pieces: Piece[], after: (rects: Rects) => LaidOut): Resized | undefined {
  const by = distanceOf(press);
  const rects = carriedRects(press, by, document, pieces);
  const entered = resizing(document, pieces, rects);
  if (entered.length === 0) return undefined;
  const [was, now] = [boxesOf(pieces), boxesOf(piecesAround(after(rects), pageAround(document, pieces), new Set(entered)))];
  const boxes = new Map<string, Rect>();
  for (const id of entered) {
    const [old, box] = [was.get(id)!, now.get(id)];
    if (box && (tidy(box.width - old.width) || tidy(box.height - old.height))) boxes.set(id, { ...box, x: box.x - by.dx, y: box.y - by.dy });
  }
  const held = boxes.get(grabbedIn(pieces, press.ids, press.grabbed)[0]?.node.id ?? "");
  const slip = { dx: held ? pull(held.x, held.width, press.from.x, 0) : 0, dy: held ? pull(held.y, held.height, press.from.y, 0) : 0 };
  return { boxes, slip };
}

export const stopsAt = (press: Press, { ids, into }: Landing, document: LaidOut, pieces: Piece[], after = laidAfter(document)): Stops | undefined =>
  press.kind === "move" ? stopsOf(pieces, ids, into, resizedBy(press, document, pieces, after)) : undefined;

export function draggedRects(
  press: Press,
  document: LaidOut,
  pieces: Piece[],
  { dx, dy } = distanceOf(press),
  after = laidAfter(document),
): Rects {
  if (!press.moved || (dx === 0 && dy === 0)) return {};
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    return withLost(document, pieces, carriedRects(press, { dx, dy }, document, pieces), after);
  }
  const node = press.kind === "resize" && pieces.find(({ node }) => node.id === press.id)?.node;
  if (!node) return {};
  const { line, text } = element(press.id);
  const box = boxOf(document, press.id, node);
  const rect = line ? relined(box, line.rising, press.corner, dx, dy) : resized(box, element(press.id), press.corner, dx, dy, node, ratioOf(document, node));
  const { y: _y, height: _height, ...across } = rect;
  const rects = reshaped(document, pieces, { [press.id]: text ? across : rect });
  return withLeaving(document, pieces, press.id, rects, after);
}

function withLeaving(document: LaidOut, pieces: Piece[], id: string, rects: Rects, after: (rects: Rects) => LaidOut): Rects {
  const leaving = leavingHolders(after(rects), pieces, id);
  const into = leaving[id]?.into;
  if (into === undefined) return rects;
  const left = layered(rects, leaving);
  return into && resizing(document, pieces, left).length > 0 ? withLeaving(document, pieces, id, left, after) : left;
}

function leavingHolders(document: LaidOut, pieces: Piece[], id: string): Rects {
  const root = pieces.find(({ node }) => node.id === id)!.within[0] ?? id;
  const page = document.pages!.find(({ children }) => children?.includes(root))!;
  const shown = piecesOf(document, { ...page, children: [root] });
  const destination = placesIn(shown).kept(id);
  return destination.changes ? movedRects(document, pieces, [{ id, dx: 0, dy: 0, ...destination }]) : {};
}

export const areaOf = ({ from, to }: Press): Rect => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  width: Math.abs(to.x - from.x),
  height: Math.abs(to.y - from.y),
});

export function release(press: Press, zoom: number, document: LaidOut, pieces: Piece[], after?: (rects: Rects) => LaidOut): Released {
  if (press.kind === "place") return { place: drawnElement(press, zoom, pieces) };
  if (press.kind === "write") return { write: press.from };
  if (press.kind === "area") return { select: [...new Set([...press.kept, ...enclosed(pieces, areaOf(press), unitsIn(pieces, press.kept))])] };
  if (press.kind === "resize") return { resize: draggedRects(press, document, pieces, snapped(press, undefined, zoom, document), after) };
  if (!press.moved) return { select: press.clicked };
  const { dx, dy } = snapped(press, stopsAt(press, landingOf(press, document, pieces)!, document, pieces, after), zoom, document);
  const rects = draggedRects(press, document, pieces, { dx, dy }, after);
  const flowing = laidIn(document);
  const ids = targetsOf(document, pieces, press.ids).filter((id) => rects[id] || !flowing.has(id));
  const still = outermost(pieces, press.ids).filter((id) => rects[id]?.into === undefined);
  const stuck = draggedInVain(document, pieces, still, press.grabbed);
  const told = stuck.length > 0 && { stuck };
  if (ids.length === 0 || (dx === 0 && dy === 0)) return { select: press.ids, ...told };
  return { move: { ids, dx, dy }, rects, ...told };
}

export function isOutOfView(rects: Rect[], view: View, { clientWidth, clientHeight }: Pick<HTMLElement, "clientWidth" | "clientHeight">) {
  const inside = { x: view.x, y: view.y, width: clientWidth / view.zoom, height: clientHeight / view.zoom };
  const seen = rects.map((rect) => overlap(rect, inside));
  return seen.length > 0 && seen.every(({ width, height }) => width < 0 || height < 0);
}

export function layered(below: Rects, above: Rects): Rects {
  const kept = Object.entries(below).filter(([id]) => above[id]?.into === undefined);
  return { ...Object.fromEntries(kept), ...Object.fromEntries(Object.entries(above).map(([id, rect]) => [id, { ...below[id], ...rect }])) };
}

export const panelDocument = (press: Press | undefined, written: LaidOut, drawn: LaidOut): LaidOut => (press?.kind === "move" ? drawn : written);

export const newParents = (rects: Rects): { [id: string]: string } =>
  Object.fromEntries(Object.entries(rects).flatMap(([id, { into }]) => (into === undefined ? [] : [[id, into]])));

export function withRects(document: Contents, rects: Rects): Contents {
  const moved = Object.entries(rects).filter(([id]) => document.elements?.[id]);
  if (moved.length === 0) return document;
  const changed = Object.fromEntries(moved.map(([id, { into, ...rect }]) => [id, applied(document.elements![id]!, rect)]));
  const pageOf = pagesIn(document);
  const parents = moved.flatMap(([id, { into }]): [string, string][] => {
    const parent = into === "" ? pageOf(id) : into && document.elements![into] && into;
    return parent ? [[id, parent]] : [];
  });
  return broughtToFront({ ...document, elements: { ...document.elements, ...changed } }, new Map(parents));
}

function pagesIn(document: Contents) {
  const parents = parentsIn(document);
  const pages = new Map((document.pages ?? []).flatMap((page) => (page.children ?? []).map((id) => [id, page.id] as const)));
  return (id: string): string | undefined => {
    let root = id;
    for (let parent = parents.get(root); parent; parent = parents.get(root)) root = parent;
    return pages.get(root);
  };
}

function broughtToFront(document: Contents, parents: Map<string, string>): Contents {
  if (parents.size === 0) return document;
  const arrived = new Map<string, string[]>();
  for (const [id, into] of parents) {
    const ids = arrived.get(into) ?? [];
    ids.push(id);
    arrived.set(into, ids);
  }
  const reordered = <T extends { children: string[] | null }>(row: T, own: string): T => {
    const kept = (row.children ?? []).filter((id) => (parents.get(id) ?? own) === own);
    const ids = arrived.get(own) ?? [];
    let settled = 0;
    for (const id of kept) if (id === ids[settled]) settled++;
    const arriving = new Set(ids.slice(settled));
    return { ...row, children: [...kept.filter((id) => !arriving.has(id)), ...arriving] };
  };
  const elements = Object.entries(document.elements!).map(([id, element]) => [id, reordered(element!, id)]);
  return { ...document, pages: document.pages!.map((page) => reordered(page, page.id)), elements: Object.fromEntries(elements) };
}
