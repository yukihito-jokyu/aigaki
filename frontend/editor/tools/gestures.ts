import type { Contents } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import { drawnFrame, SMALLEST_DRAG, type Tool } from "./frames.ts";
import { boxOf, elementAt, enclosed, outermost, type Piece, type Point, targetsOf } from "./selection.ts";

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];
export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | { kind: "place" }
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

export type Rects = { [id: string]: Partial<Rect> };

export type Released =
  | { select: string[] }
  | { place: Rect | undefined }
  | { move: { ids: string[]; dx: number; dy: number }; rects: Rects }
  | { resize: Rects };

const HANDLE_REACH = 6;

export function handleAt(pieces: Piece[], resizable: string[], at: Point, zoom: number): Handle | undefined {
  const near = (a: number, b: number) => Math.abs(a - b) * zoom <= HANDLE_REACH;
  for (const id of resizable) {
    const box = boxOf(pieces, id);
    const corner = box && CORNERS.find((corner) => near(at.x, corner.includes("w") ? box.x : box.x + box.width) && near(at.y, corner.includes("n") ? box.y : box.y + box.height));
    if (corner) return { id, corner };
  }
  return undefined;
}

export function pressAt(tool: Tool, at: Point, pieces: Piece[], selected: string[], shift: boolean, handle?: Handle): Press {
  const start = { from: at, to: at, moved: false };
  if (tool === "frame") return { ...start, kind: "place" };
  if (handle) return { ...start, kind: "resize", ...handle };
  const pressed = elementAt(pieces, at);
  if (!pressed) return { ...start, kind: "area", kept: shift ? selected : [] };
  const added = selected.includes(pressed) ? selected : [...(shift ? selected : []), pressed];
  return { ...start, kind: "move", ids: added, clicked: shift ? added : [pressed] };
}

export function dragTo(press: Press, to: Point, zoom: number): Press {
  const distance = Math.max(Math.abs(to.x - press.from.x), Math.abs(to.y - press.from.y));
  return { ...press, to, moved: press.moved || distance * zoom >= SMALLEST_DRAG };
}

const distanceOf = ({ from, to }: Press) => ({ dx: Math.round(to.x - from.x), dy: Math.round(to.y - from.y) });

function resized({ x, y, width, height }: Rect, corner: Corner, dx: number, dy: number): Partial<Rect> {
  const left = Math.min(dx, width);
  const top = Math.min(dy, height);
  return {
    ...(corner.includes("w") ? { x: x + left, width: width - left } : { width: Math.max(0, width + dx) }),
    ...(corner.includes("n") ? { y: y + top, height: height - top } : { height: Math.max(0, height + dy) }),
  };
}

export function draggedRects(press: Press, document: Contents, pieces: Piece[]): Rects {
  if (!press.moved) return {};
  const { dx, dy } = distanceOf(press);
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    return Object.fromEntries(outermost(pieces, press.ids).map((id) => [id, { x: element(id).x + dx, y: element(id).y + dy }]));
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

export function withRects(document: Contents, rects: Rects): Contents {
  const moved = Object.entries(rects).filter(([id]) => document.elements?.[id]);
  if (moved.length === 0) return document;
  return { ...document, elements: { ...document.elements, ...Object.fromEntries(moved.map(([id, rect]) => [id, { ...document.elements![id]!, ...rect }])) } };
}
