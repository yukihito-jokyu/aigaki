import type { Contents, Element } from "../../render/document.ts";
import type { Node, Rect } from "../../render/scene.ts";
import { type Arrangement, type Distance, distancesOf, shifted, snap, type Snapped, type Stops, stopsOf } from "./alignment.ts";
import { SMALLEST_DRAG, type Tool } from "./frames.ts";
import { boxesOf, type Corner, drawnIn, elementAt, enclosed, holdersAt, isAt, isCovered, isScreen, meets, movedBy, outermost, type Outline, outlinesOf, painted, paintedAbove, paints, type Piece, piecesAt, type Point, sizeOf, targetsOf, toggled } from "./selection.ts";
import { type Drawn, drawnElement, type Placing } from "./shapes.ts";

export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | ({ kind: "place" } & Placing)
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; grabbed: string; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

type Moving = Extract<Press, { kind: "move" }>;
type Destination = { into: string; changes: boolean };

export type Rects = { [id: string]: Partial<Rect> & { rising?: boolean; into?: string } };

export type Released =
  | { select: string[] }
  | { place: Drawn | undefined }
  | { move: { ids: string[]; dx: number; dy: number }; rects: Rects }
  | { resize: Rects };

const HANDLE_REACH = 6;
// isAt は右と下の端を外とみなすので、端にある中心を、この割合だけ内側で調べる。
const INWARD = 1e-9;

export function handleAt(pieces: Piece[], outlines: Outline[], at: Point, zoom: number): Handle | undefined {
  const touched = piecesAt(pieces, at, zoom).map(({ node }) => node);
  const under = new Set(touched.map(({ id }) => id));
  const pressed = [...outlines.filter(({ id }) => under.has(id)), ...touched.slice(-1)];
  const sideOf = (outline: Outline | Piece["node"], side: "width" | "height") =>
    "ends" in outline ? Math.hypot(outline.width, outline.height) : outline[side];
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

export function pressAt(
  tool: Tool,
  at: Point,
  pieces: Piece[],
  selected: string[],
  shift: boolean,
  handle: Handle | undefined,
  zoom: number,
): Press {
  const start = { from: at, to: at, moved: false };
  if (tool !== "select") return { ...start, kind: "place", tool };
  if (handle) return { ...start, kind: "resize", ...handle };
  const pressed = elementAt(pieces, at, zoom);
  if (!pressed) return { ...start, kind: "area", kept: shift ? selected : [] };
  const added = isChosen(pieces, selected, pressed) ? selected : [...(shift ? selected : []), pressed];
  return { ...start, kind: "move", ids: added, grabbed: pressed, clicked: shift ? toggled(selected, pressed) : [pressed] };
}

function isChosen(pieces: Piece[], selected: string[], pressed: string): boolean {
  const wanted = new Set(selected);
  const above = new Set(pieces.find(({ node }) => node.id === pressed)!.within);
  return wanted.has(pressed) || pieces.some(({ node }) => node.type === "group" && above.has(node.id) && wanted.has(node.id));
}

export function dragTo<P extends Press>(press: P, to: Point, zoom: number): P {
  const distance = Math.max(Math.abs(to.x - press.from.x), Math.abs(to.y - press.from.y));
  return { ...press, to, moved: press.moved || distance * zoom >= SMALLEST_DRAG };
}

const distanceOf = ({ from, to }: Press): Distance => ({ dx: Math.round(to.x - from.x), dy: Math.round(to.y - from.y) });

export function snapped(press: Press, stops: Stops | undefined, zoom: number): Snapped {
  if (!stops || !press.moved) return { ...distanceOf(press), guides: [] };
  return snap(stops, press.to.x - press.from.x, press.to.y - press.from.y, zoom);
}

function resized({ x, y, width, height }: Rect, corner: Corner, dx: number, dy: number): Partial<Rect> {
  const west = width === 0 ? dx < 0 : corner.includes("w");
  const north = height === 0 ? dy < 0 : corner.includes("n");
  const left = Math.min(dx, width);
  const top = Math.min(dy, height);
  return {
    ...(west ? { x: x + left, width: width - left } : { width: Math.max(0, width + dx) }),
    ...(north ? { y: y + top, height: height - top } : { height: Math.max(0, height + dy) }),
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
  return { x: across.start, width: across.size, y: down.start, height: down.size, rising: rising !== (across.over !== down.over) };
}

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

  const isFrame = ({ node }: Piece) => node.type === "frame";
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
  const destination = destinationsOf(press, by, grabbed, pieces);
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

function destinationsOf({ from, to }: Press, by: Distance, grabbed: Piece[], pieces: Piece[]) {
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
    const follows = id === grabbed[0]?.node.id || kept !== now || !now || isAt(holder(now), from);
    const next = follows ? entered.filter(shows).at(-1) : undefined;
    const into = next && !(kept && holder(kept).within.includes(next)) ? next : kept;
    return { into: into ?? "", changes: into !== now };
  };
}

export function holdersAfter(press: Press, document: Contents, pieces: Piece[]): string[] {
  if (press.kind !== "move") return [];
  const destination = destinationsAfter(press, distanceOf(press), document, pieces);
  return [...new Set(outermost(pieces, press.ids).map((id) => destination(id).into))];
}

const middleOf = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 });

function destinationsInSight(pieces: Piece[]) {
  const boxes = boxesOf(pieces);
  const drawnOf = drawnIn(pieces);
  const known = new Map([...pieces].reverse().map((piece) => [piece.node.id, piece]));
  const isFrame = (holder: Piece) => holder.node.type === "frame";
  return (id: string, by: Distance): Destination => {
    const holders = known.get(id)!.within.flatMap((id) => (known.get(id)?.holds ? known.get(id)! : []));
    const from = middleOf(boxes.get(id)!);
    const drawn = drawnOf.get(id);
    const isCentered = (holder: Piece, at: Point) => {
      const inward = middleOf(holder.seen);
      return isAt(holder, { x: at.x + (inward.x - at.x) * INWARD, y: at.y + (inward.y - at.y) * INWARD });
    };
    const shows = (holder: Piece) => !drawn || drawn.some((node) => meets(holder, movedBy(node, by)));
    const stays = (holder: Piece) =>
      (isCentered(holder, { x: from.x + by.dx, y: from.y + by.dy }) || !isCentered(holder, from)) && shows(holder);
    const cut = holders.findIndex((holder) => isFrame(holder) && !stays(holder));
    const kept = (cut < 0 ? holders : holders.slice(0, cut)).filter(stays).at(-1);
    return { into: kept?.node.id ?? "", changes: kept !== holders.at(-1) };
  };
}

function movedRects(document: Contents, moves: (Distance & Destination & { id: string })[]): Rects {
  const element = (id: string) => document.elements![id]!;
  const parents = parentsIn(document);
  const originOf = (id: string | undefined) => {
    const at = { x: 0, y: 0 };
    for (let next = id; next; next = parents.get(next)) {
      at.x += element(next).x;
      at.y += element(next).y;
    }
    return at;
  };
  const carried = moves.map(({ id, dx, dy, into, changes }) => {
    const at = { x: shifted(element(id).x, dx), y: shifted(element(id).y, dy) };
    if (!changes) return [id, at];
    const [was, now] = [originOf(parents.get(id)), originOf(into)];
    return [id, { x: shifted(at.x, was.x - now.x), y: shifted(at.y, was.y - now.y), into }];
  });
  return Object.fromEntries(carried);
}

export function arranged(document: Contents, pieces: Piece[], selected: string[], arrangement: Arrangement): Rects {
  const destination = destinationsInSight(pieces);
  return movedRects(document, distancesOf(pieces, selected, arrangement).map((move) => ({ ...move, ...destination(move.id, move) })));
}

export function draggedRects(press: Press, document: Contents, pieces: Piece[], { dx, dy } = distanceOf(press)): Rects {
  if (!press.moved) return {};
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    if (dx === 0 && dy === 0) return {};
    const destination = destinationsAfter(press, { dx, dy }, document, pieces);
    return movedRects(document, outermost(pieces, press.ids).map((id) => ({ id, dx, dy, ...destination(id) })));
  }
  if (press.kind === "resize" && element(press.id)) {
    const { line } = element(press.id);
    return { [press.id]: line ? relined(element(press.id), line.rising, press.corner, dx, dy) : resized(element(press.id), press.corner, dx, dy) };
  }
  return {};
}

export const areaOf = ({ from, to }: Press): Rect => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  width: Math.abs(to.x - from.x),
  height: Math.abs(to.y - from.y),
});

export function release(press: Press, zoom: number, document: Contents, pieces: Piece[]): Released {
  if (press.kind === "place") return { place: drawnElement(press, zoom, pieces) };
  if (press.kind === "area") return { select: [...new Set([...press.kept, ...enclosed(pieces, areaOf(press))])] };
  if (press.kind === "resize") return { resize: draggedRects(press, document, pieces) };
  if (!press.moved) return { select: press.clicked };
  const { dx, dy } = snapped(press, stopsOf(pieces, press.ids, holdersAfter(press, document, pieces)), zoom);
  if (dx === 0 && dy === 0) return { select: press.ids };
  return { move: { ids: targetsOf(document, pieces, press.ids), dx, dy }, rects: draggedRects(press, document, pieces, { dx, dy }) };
}

export function layered(below: Rects, above: Rects): Rects {
  const kept = Object.entries(below).filter(([id]) => above[id]?.into === undefined);
  return { ...Object.fromEntries(kept), ...Object.fromEntries(Object.entries(above).map(([id, rect]) => [id, { ...below[id], ...rect }])) };
}

export const newParents = (rects: Rects): { [id: string]: string } =>
  Object.fromEntries(Object.entries(rects).flatMap(([id, { into }]) => (into === undefined ? [] : [[id, into]])));

export function withRects(document: Contents, rects: Rects): Contents {
  const moved = Object.entries(rects).filter(([id]) => document.elements?.[id]);
  if (moved.length === 0) return document;
  const changed = (element: Element, { rising, into, ...rect }: Rects[string]): Element => ({
    ...element,
    ...rect,
    ...(rising !== undefined && element.line && { line: { ...element.line, rising } }),
  });
  const elements = Object.fromEntries(moved.map(([id, rect]) => [id, changed(document.elements![id]!, rect)]));
  const pageOf = pagesIn(document);
  const parents = moved.flatMap(([id, { into }]): [string, string][] => {
    const parent = into === "" ? pageOf(id) : into && document.elements![into] && into;
    return parent ? [[id, parent]] : [];
  });
  return broughtToFront({ ...document, elements: { ...document.elements, ...elements } }, new Map(parents));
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
  const reordered = <T extends { children: string[] | null }>(row: T, own: string): T => ({
    ...row,
    children: [...new Set([...(row.children ?? []).filter((id) => (parents.get(id) ?? own) === own), ...(arrived.get(own) ?? [])])],
  });
  const elements = Object.entries(document.elements!).map(([id, element]) => [id, reordered(element!, id)]);
  return { ...document, pages: document.pages!.map((page) => reordered(page, page.id)), elements: Object.fromEntries(elements) };
}
