import type { Contents } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import { drawnFrame, SMALLEST_DRAG, type Tool } from "./frames.ts";
import { contains, elementAt, enclosed, outermost, type Outline, type Piece, piecesAt, type Point, showsIn, targetsOf } from "./selection.ts";

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];
export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | { kind: "place" }
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

export type Rects = { [id: string]: Partial<Rect> & { outOf?: string } };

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

const parentsIn = ({ elements }: Contents) =>
  new Map(Object.entries(elements ?? {}).flatMap(([id, element]) => (element!.children ?? []).map((child) => [child, id] as const)));

function framesLeft({ from, to }: Press, pieces: Piece[], dx: number, dy: number) {
  const parts = new Map<string, Piece[]>();
  for (const piece of pieces) parts.set(piece.node.id, [...(parts.get(piece.node.id) ?? []), piece]);
  return (id: string): string | undefined => {
    const own = parts.get(id)!;
    const { within } = own[0]!;
    const stays = within.map((frame) => {
      const { seen } = parts.get(frame)![0]!;
      const cursorLeft = contains(seen, from) && !contains(seen, to);
      return !cursorLeft && own.some(({ node }) => showsIn(seen, { ...node, x: node.x + dx, y: node.y + dy }));
    });
    return within[stays.lastIndexOf(true) + 1];
  };
}

export function draggedRects(press: Press, document: Contents, pieces: Piece[]): Rects {
  if (!press.moved) return {};
  const { dx, dy } = distanceOf(press);
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    const frameLeft = framesLeft(press, pieces, dx, dy);
    const parents = parentsIn(document);
    const carried = outermost(pieces, press.ids).map((id) => {
      const outOf = frameLeft(id);
      const at = { x: element(id).x + dx, y: element(id).y + dy };
      for (let inside = id; outOf && inside !== outOf; ) {
        inside = parents.get(inside)!;
        at.x += element(inside).x;
        at.y += element(inside).y;
      }
      return [id, { ...at, ...(outOf && { outOf }) }];
    });
    return Object.fromEntries(carried.reverse());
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

export const layered = (below: Rects, above: Rects): Rects => ({
  ...below,
  ...Object.fromEntries(Object.entries(above).map(([id, rect]) => [id, { ...below[id], ...rect }])),
});

export const framesOutOf = (rects: Rects): { [id: string]: string } =>
  Object.fromEntries(Object.entries(rects).flatMap(([id, { outOf }]) => (outOf ? [[id, outOf]] : [])));

export function withRects(document: Contents, rects: Rects): Contents {
  const moved = Object.entries(rects).filter(([id]) => document.elements?.[id]);
  if (moved.length === 0) return document;
  const changed = Object.fromEntries(moved.map(([id, { outOf, ...rect }]) => [id, { ...document.elements![id]!, ...rect }]));
  const frames = Object.entries(framesOutOf(rects)).filter(([id, frame]) => document.elements![id] && document.elements![frame]);
  return takenOut({ ...document, elements: { ...document.elements, ...changed } }, new Map(frames));
}

function takenOut(document: Contents, frames: Map<string, string>): Contents {
  if (frames.size === 0) return document;
  const inFrontOf = new Map<string, string[]>();
  for (const [id, frame] of [...frames].reverse()) {
    const placed = inFrontOf.get(frame) ?? [];
    placed.push(id);
    inFrontOf.set(frame, placed);
  }
  const reordered = <T extends { children: string[] | null }>(row: T): T => ({
    ...row,
    children: (row.children ?? []).flatMap((id) => [...(frames.has(id) ? [] : [id]), ...(inFrontOf.get(id) ?? [])]),
  });
  const elements = Object.entries(document.elements!).map(([id, element]) => [id, reordered(element!)]);
  return { ...document, pages: document.pages!.map(reordered), elements: Object.fromEntries(elements) };
}
