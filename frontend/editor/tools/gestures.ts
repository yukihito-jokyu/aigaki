import type { Contents } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import { shifted, snap, type Snapped, type Stops, stopsOf } from "./alignment.ts";
import { drawnFrame, SMALLEST_DRAG, type Tool } from "./frames.ts";
import { elementAt, enclosed, outermost, type Outline, type Piece, piecesAt, type Point, targetsOf } from "./selection.ts";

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
  return { ...start, kind: "move", ids: added, clicked: shift ? added : [pressed] };
}

export function dragTo(press: Press, to: Point, zoom: number): Press {
  const distance = Math.max(Math.abs(to.x - press.from.x), Math.abs(to.y - press.from.y));
  return { ...press, to, moved: press.moved || distance * zoom >= SMALLEST_DRAG };
}

const distanceOf = ({ from, to }: Press) => ({ dx: Math.round(to.x - from.x), dy: Math.round(to.y - from.y) });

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

export function draggedRects(press: Press, document: Contents, pieces: Piece[], { dx, dy } = distanceOf(press)): Rects {
  if (!press.moved) return {};
  const element = (id: string) => document.elements![id]!;
  if (press.kind === "move") {
    return Object.fromEntries(outermost(pieces, press.ids).map((id) => [id, { x: shifted(element(id).x, dx), y: shifted(element(id).y, dy) }]));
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
  if (press.kind === "resize") return { resize: draggedRects(press, document, pieces) };
  if (!press.moved) return { select: press.clicked };
  const { dx, dy } = snapped(press, stopsOf(pieces, press.ids), zoom);
  return { move: { ids: targetsOf(document, pieces, press.ids), dx, dy }, rects: draggedRects(press, document, pieces, { dx, dy }) };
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
