import type { Contents, Element } from "../../render/document.ts";
import type { Node, Rect } from "../../render/scene.ts";
import { SMALLEST_DRAG, type Tool } from "./frames.ts";
import { contains, type Corner, elementAt, enclosed, outermost, type Outline, type Piece, piecesAt, type Point, showsIn, targetsOf } from "./selection.ts";
import { type Drawn, drawnElement, type Placing, placingAt } from "./shapes.ts";

export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | ({ kind: "place" } & Placing)
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

export type Rects = { [id: string]: Partial<Rect> & { rising?: boolean; into?: string } };

export type Released =
  | { select: string[] }
  | { place: Drawn | undefined }
  | { move: { ids: string[]; dx: number; dy: number }; rects: Rects }
  | { resize: Rects };

const HANDLE_REACH = 6;

export function handleAt(pieces: Piece[], outlines: Outline[], at: Point, zoom: number): Handle | undefined {
  const touched = piecesAt(pieces, at, zoom).map(({ node }) => node);
  const under = new Set(touched.map(({ id }) => id));
  const pressed = [...outlines.filter(({ id }) => under.has(id)), ...touched.slice(-1)];
  const sideOf = (outline: Outline | Node, side: "width" | "height") =>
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
  if (tool !== "select") return { ...start, kind: "place", ...placingAt(tool, piecesAt(pieces, at, zoom)) };
  if (handle) return { ...start, kind: "resize", ...handle };
  const pressed = elementAt(pieces, at, zoom);
  if (!pressed) return { ...start, kind: "area", kept: shift ? selected : [] };
  const added = selected.includes(pressed) ? selected : [...(shift ? selected : []), pressed];
  const toggled = added === selected ? selected.filter((id) => id !== pressed) : added;
  return { ...start, kind: "move", ids: added, clicked: shift ? toggled : [pressed] };
}

export function dragTo(press: Press, to: Point, zoom: number): Press {
  const distance = Math.max(Math.abs(to.x - press.from.x), Math.abs(to.y - press.from.y));
  return { ...press, to, moved: press.moved || distance * zoom >= SMALLEST_DRAG };
}

const distanceOf = ({ from, to }: Press) => ({ dx: Math.round(to.x - from.x), dy: Math.round(to.y - from.y) });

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

function leavingFrames({ from, to }: Press, pieces: Piece[], dx: number, dy: number) {
  const parts = new Map<string, Piece[]>();
  for (const piece of pieces) parts.set(piece.node.id, [...(parts.get(piece.node.id) ?? []), piece]);
  return (id: string): string | undefined => {
    const own = parts.get(id)!;
    const { within } = own[0]!;
    const stays = within.map((frame) => {
      const { seen } = parts.get(frame)![0]!;
      const cursorLeft = contains(seen, from) && !contains(seen, to);
      return !cursorLeft && own.some(({ node }) => showsIn({ ...seen, x: seen.x - dx, y: seen.y - dy }, node));
    });
    const kept = stays.lastIndexOf(true);
    return kept === within.length - 1 ? undefined : (within[kept] ?? "");
  };
}

export function draggedRects(press: Press, document: Contents, pieces: Piece[]): Rects {
  if (!press.moved) return {};
  const { dx, dy } = distanceOf(press);
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    const destination = leavingFrames(press, pieces, dx, dy);
    const parents = parentsIn(document);
    const carried = outermost(pieces, press.ids).map((id) => {
      const into = destination(id);
      const at = { x: element(id).x + dx, y: element(id).y + dy };
      if (into === undefined) return [id, at];
      for (let parent = parents.get(id); parent && parent !== into; parent = parents.get(parent)) {
        at.x += element(parent).x;
        at.y += element(parent).y;
      }
      return [id, { ...at, into }];
    });
    return Object.fromEntries(carried);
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
  if (press.kind === "place") return { place: drawnElement(press, zoom) };
  if (press.kind === "area") return { select: [...new Set([...press.kept, ...enclosed(pieces, areaOf(press))])] };
  const rects = draggedRects(press, document, pieces);
  if (press.kind === "resize") return { resize: rects };
  return press.moved ? { move: { ids: targetsOf(document, pieces, press.ids), ...distanceOf(press) }, rects } : { select: press.clicked };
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
