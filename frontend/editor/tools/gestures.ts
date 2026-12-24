import type { Contents } from "../../render/document.ts";
import type { Node, Rect } from "../../render/scene.ts";
import { drawnFrame, SMALLEST_DRAG, type Tool } from "./frames.ts";
import { contains, elementAt, enclosed, outermost, type Outline, type Piece, piecesAt, type Point, showsIn, targetsOf, toggled } from "./selection.ts";

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];
export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | { kind: "place" }
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

export type Rects = { [id: string]: Partial<Rect> & { into?: string } };

export type Released =
  | { select: string[] }
  | { place: Rect | undefined }
  | { move: { ids: string[]; dx: number; dy: number }; rects: Rects }
  | { resize: Rects };

const HANDLE_REACH = 6;

export function handleAt(pieces: Piece[], outlines: Outline[], at: Point, zoom: number): Handle | undefined {
  const touched = piecesAt(pieces, at).map(({ node }) => node);
  const under = new Set(touched.map(({ id }) => id));
  const pressed = [...outlines.filter(({ id }) => under.has(id)), ...touched.slice(-1)];
  const reach = (side: "width" | "height") => Math.min(HANDLE_REACH, ...pressed.map((outline) => (outline[side] * zoom) / 2 - HANDLE_REACH));
  const [reachX, reachY] = [reach("width"), reach("height")];
  const [nearest] = outlines
    .filter(({ handles }) => handles)
    .flatMap(({ id, x, y, width, height }) =>
      CORNERS.map((corner) => ({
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

export function pressAt(tool: Tool, at: Point, pieces: Piece[], selected: string[], shift: boolean, handle?: Handle): Press {
  const start = { from: at, to: at, moved: false };
  if (tool === "frame") return { ...start, kind: "place" };
  if (handle) return { ...start, kind: "resize", ...handle };
  const pressed = elementAt(pieces, at);
  if (!pressed) return { ...start, kind: "area", kept: shift ? selected : [] };
  const added = holds(pieces, selected, pressed) ? selected : [...(shift ? selected : []), pressed];
  return { ...start, kind: "move", ids: added, clicked: shift ? toggled(selected, pressed) : [pressed] };
}

function holds(pieces: Piece[], selected: string[], pressed: string): boolean {
  const wanted = new Set(selected);
  const above = new Set(pieces.find(({ node }) => node.id === pressed)!.within);
  return wanted.has(pressed) || pieces.some(({ node }) => node.type === "group" && above.has(node.id) && wanted.has(node.id));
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

const parentsIn = ({ elements }: Contents) =>
  new Map(Object.entries(elements ?? {}).flatMap(([id, element]) => (element!.children ?? []).map((child) => [child, id] as const)));

function leavingFrames({ from, to }: Press, pieces: Piece[], dx: number, dy: number) {
  const found = new Map<string, Piece>();
  const drawn = new Map<string, Node[]>();
  const isFrame = (id: string) => found.get(id)?.node.type === "frame";
  for (const piece of pieces) {
    const { node, within } = piece;
    if (!found.has(node.id)) found.set(node.id, piece);
    if (node.type === "group") continue;
    for (const id of [node.id, ...within.slice(within.lastIndexOf(within.filter(isFrame).at(-1) ?? "") + 1)]) {
      const nodes = drawn.get(id);
      if (nodes) nodes.push(node);
      else drawn.set(id, [node]);
    }
  }
  return (id: string): string | undefined => {
    const own = drawn.get(id);
    const frames = found.get(id)!.within.filter(isFrame);
    const stays = frames.map((frame) => {
      const { seen } = found.get(frame)!;
      const cursorLeft = contains(seen, from) && !contains(seen, to);
      return !cursorLeft && (!own || own.some((node) => showsIn(seen, { ...node, x: node.x + dx, y: node.y + dy })));
    });
    const kept = stays.lastIndexOf(true);
    return kept === frames.length - 1 ? undefined : (frames[kept] ?? "");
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
  if (press.kind === "resize" && element(press.id)) return { [press.id]: resized(element(press.id), press.corner, dx, dy) };
  return {};
}

export const areaOf = ({ from, to }: Press): Rect => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  width: Math.abs(to.x - from.x),
  height: Math.abs(to.y - from.y),
});

export function release(press: Press, zoom: number, document: Contents, pieces: Piece[]): Released {
  if (press.kind === "place") return { place: drawnFrame(press, zoom) };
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
  const changed = Object.fromEntries(moved.map(([id, { into, ...rect }]) => [id, { ...document.elements![id]!, ...rect }]));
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
  const reordered = <T extends { children: string[] | null }>(row: T, own: string): T => ({
    ...row,
    children: [...new Set([...(row.children ?? []).filter((id) => (parents.get(id) ?? own) === own), ...(arrived.get(own) ?? [])])],
  });
  const elements = Object.entries(document.elements!).map(([id, element]) => [id, reordered(element!, id)]);
  return { ...document, pages: document.pages!.map((page) => reordered(page, page.id)), elements: Object.fromEntries(elements) };
}
