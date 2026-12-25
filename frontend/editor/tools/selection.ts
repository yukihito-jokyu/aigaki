import type { Color, Contents, Element, Page } from "../../render/document.ts";
import type { Letters } from "../../render/paragraph.ts";
import { around, type Node, type Rect, resolve } from "../../render/scene.ts";

export type Point = { x: number; y: number };

export type Piece = { node: Node; seen: Rect; within: string[] };

export type Outline = Rect & { id: string; handles: boolean };

export type Chosen = Element & { id: string; fill?: Color; letters?: Letters; screen: boolean };

function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

function split(nodes: Node[], within: string[], clip?: Rect): Piece[] {
  return nodes
    .filter(({ locked }) => !locked)
    .flatMap((node) => {
      const seen = clip ? overlap(node, clip) : node;
      const inside = node.type === "frame" ? node.children.filter(({ id }) => id !== node.id) : [];
      return [{ node, seen, within }, ...split(inside, [...within, node.id], seen)];
    });
}

export function piecesOf(document: Contents, page?: Page): Piece[] {
  try {
    return page ? split(resolve(document, page), []) : [];
  } catch {
    return [];
  }
}

export const contains = ({ x, y, width, height }: Rect, at: Point) => at.x >= x && at.x < x + width && at.y >= y && at.y < y + height;

function covers(node: Node, { x, y }: Point): boolean {
  const radius = node.type === "rectangle" ? Math.min(node.radius, node.width / 2, node.height / 2) : 0;
  const dx = Math.max(node.x + radius - x, x - (node.x + node.width - radius), 0);
  const dy = Math.max(node.y + radius - y, y - (node.y + node.height - radius), 0);
  return Math.hypot(dx, dy) <= radius;
}

export function showsIn(range: Rect, node: Node): boolean {
  const seen = overlap(node, range);
  if (seen.width < Math.min(node.width, 1) / 2 || seen.height < Math.min(node.height, 1) / 2) return false;
  const nearest = (start: number, length: number, center: number) => Math.min(Math.max(center, start), start + length);
  return covers(node, {
    x: nearest(seen.x, seen.width, node.x + node.width / 2),
    y: nearest(seen.y, seen.height, node.y + node.height / 2),
  });
}

export const piecesAt = (pieces: Piece[], at: Point): Piece[] => pieces.filter(({ node, seen }) => contains(seen, at) && covers(node, at));

export const elementAt = (pieces: Piece[], at: Point): string | undefined => piecesAt(pieces, at).at(-1)?.node.id;

const encloses = (area: Rect, { x, y, width, height }: Rect) =>
  x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height;

export function enclosed(pieces: Piece[], area: Rect): string[] {
  const visible = pieces.filter(({ seen }) => seen.width > 0 && seen.height > 0);
  const outside = new Set(visible.filter(({ seen }) => !encloses(area, seen)).map(({ node }) => node.id));
  return outermost(pieces, visible.map(({ node }) => node.id).filter((id) => !outside.has(id)));
}

export function outermost(pieces: Piece[], ids: string[]): string[] {
  const wanted = new Set(ids);
  const found = pieces.filter(({ node, within }) => wanted.has(node.id) && !within.some((id) => wanted.has(id)));
  return [...new Set(found.map(({ node }) => node.id))];
}

export function outlinesOf(document: Contents, pieces: Piece[], selected: string[], handles: boolean): Outline[] {
  const boxes = new Map<string, Rect>();
  for (const { node } of pieces) boxes.set(node.id, around([boxes.get(node.id) ?? node, node])!);
  return selected.flatMap((id) => {
    const box = boxes.get(id);
    return box ? [{ ...box, id, handles: handles && resizable(document.elements![id]!) }] : [];
  });
}

export function chosenOf(document: Contents, page: Page | undefined, pieces: Piece[], selected: string[]): Chosen[] {
  const nodes = new Map(pieces.map(({ node }) => [node.id, node]));
  return selected.flatMap((id) => {
    const node = nodes.get(id);
    if (!node) return [];
    const element = document.elements![id]!;
    const fill = "fill" in node ? node.fill : node.type === "text" ? node.color : undefined;
    const letters = node.type === "text" ? node : undefined;
    return [{ ...element, id, fill, letters, screen: !!element.frame && !!page?.children?.includes(id) }];
  });
}

export const targetsOf = (document: Contents, pieces: Piece[], selected: string[]): string[] => [
  ...outermost(pieces, selected),
  ...selected.filter((id) => !document.elements?.[id]),
];

export const resizable = ({ instance }: Element) => !instance;
