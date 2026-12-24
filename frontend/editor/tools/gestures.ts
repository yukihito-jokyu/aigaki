import type { Contents, Element } from "../../render/document.ts";
import type { Node, Rect } from "../../render/scene.ts";
import { SMALLEST_DRAG, type Tool } from "./frames.ts";
import { type Corner, elementAt, enclosed, outermost, type Outline, type Piece, piecesAt, type Point, targetsOf } from "./selection.ts";
import { type Drawn, drawnElement, type Placing, placingAt } from "./shapes.ts";

export type Handle = { id: string; corner: Corner };

export type Press = { from: Point; to: Point; moved: boolean } & (
  | ({ kind: "place" } & Placing)
  | { kind: "area"; kept: string[] }
  | { kind: "move"; ids: string[]; clicked: string[] }
  | ({ kind: "resize" } & Handle)
);

export type Rects = { [id: string]: Partial<Rect> & { rising?: boolean } };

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
  return { ...start, kind: "move", ids: added, clicked: shift ? added : [pressed] };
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

export function draggedRects(press: Press, document: Contents, pieces: Piece[]): Rects {
  if (!press.moved) return {};
  const { dx, dy } = distanceOf(press);
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    return Object.fromEntries(outermost(pieces, press.ids).map((id) => [id, { x: element(id).x + dx, y: element(id).y + dy }]));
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

export const layered = (below: Rects, above: Rects): Rects => ({
  ...below,
  ...Object.fromEntries(Object.entries(above).map(([id, rect]) => [id, { ...below[id], ...rect }])),
});

export function withRects(document: Contents, rects: Rects): Contents {
  const moved = Object.entries(rects).filter(([id]) => document.elements?.[id]);
  if (moved.length === 0) return document;
  const changed = (element: Element, { rising, ...rect }: Rects[string]): Element => ({
    ...element,
    ...rect,
    ...(rising !== undefined && element.line && { line: { ...element.line, rising } }),
  });
  return { ...document, elements: { ...document.elements, ...Object.fromEntries(moved.map(([id, rect]) => [id, changed(document.elements![id]!, rect)])) } };
}
