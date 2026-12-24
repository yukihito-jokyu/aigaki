import type { Color, Contents, Element, Page } from "../../render/document.ts";
import { around, grown, type Look, type Node, type Point, type Rect, resolve } from "../../render/scene.ts";

export type { Point };

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];

export type Piece = { node: Node; clip?: Rect; seen: Rect; within: string[]; holds: boolean };

export type Outline = Rect & { id: string; handles: readonly Corner[]; ends?: [Point, Point] };

export type Chosen = Element & { id: string; fill?: Color; stroke?: Look["stroke"]; radius?: number; screen: boolean };

const LINE_REACH = 4;

function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

function split(document: Contents, nodes: Node[], within: string[], clip?: Rect): Piece[] {
  return nodes
    .filter(({ locked }) => !locked)
    .flatMap((node) => {
      const seen = clip ? overlap(node, clip) : node;
      const inside = node.type === "frame" ? node.children.filter(({ id }) => id !== node.id) : [];
      return [{ node, clip, seen, within, holds: !!document.elements![node.id]!.frame }, ...split(document, inside, [...within, node.id], seen)];
    });
}

export function piecesOf(document: Contents, page?: Page): Piece[] {
  try {
    return page ? split(document, resolve(document, page), []) : [];
  } catch {
    return [];
  }
}

const contains = (rect: Rect, { x, y }: Point) => x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;

function besides({ x, y }: Point, from: Point, to: Point): { along: number; distance: number } {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const along = ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1);
  const nearest = Math.min(1, Math.max(0, along));
  return { along, distance: Math.hypot(x - from.x - dx * nearest, y - from.y - dy * nearest) };
}

function covers(node: Node, at: Point, zoom: number): boolean {
  const { x, y, width, height } = node;
  const stroke = "stroke" in node ? node.stroke : undefined;
  const outside = (stroke?.width ?? 0) / 2;
  if (node.type === "line") {
    const { along, distance } = besides(at, ...node.ends);
    return distance * zoom <= LINE_REACH || (along >= 0 && along <= 1 && distance <= outside);
  }
  if (!contains(grown(node, stroke), at)) return false;
  if (node.type === "ellipse") {
    return Math.hypot((at.x - x - width / 2) / (width / 2 + outside), (at.y - y - height / 2) / (height / 2 + outside)) <= 1;
  }
  if (node.type === "polygon") {
    const edges = node.corners.map((from, i) => [from, node.corners[(i + 1) % node.corners.length]!] as const);
    return (
      (contains(node, at) && edges.every(([from, to]) => (to.x - from.x) * (at.y - from.y) >= (to.y - from.y) * (at.x - from.x))) ||
      edges.some(([from, to]) => besides(at, from, to).distance <= outside)
    );
  }
  const rounded = node.type === "rectangle" ? Math.min(node.radius, width / 2, height / 2) : 0;
  const dx = Math.max(x + rounded - at.x, at.x - (x + width - rounded), 0);
  const dy = Math.max(y + rounded - at.y, at.y - (y + height - rounded), 0);
  return rounded === 0 || Math.hypot(dx, dy) <= rounded + outside;
}

export const piecesAt = (pieces: Piece[], at: Point, zoom: number): Piece[] =>
  pieces.filter(({ node, clip }) => (!clip || contains(clip, at)) && covers(node, at, zoom));

export const elementAt = (pieces: Piece[], at: Point, zoom: number): string | undefined => piecesAt(pieces, at, zoom).at(-1)?.node.id;

const encloses = (area: Rect, { x, y, width, height }: Rect) =>
  x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height;

export function enclosed(pieces: Piece[], area: Rect): string[] {
  const visible = pieces.filter(({ node, seen }) =>
    node.type === "line" ? seen.width >= 0 && seen.height >= 0 : seen.width > 0 && seen.height > 0,
  );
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
  const lines = new Map(pieces.flatMap(({ node }) => (node.type === "line" ? [[node.id, node.ends] as const] : [])));
  for (const { node } of pieces) boxes.set(node.id, around([boxes.get(node.id) ?? node, node])!);
  return selected.flatMap((id) => {
    const box = boxes.get(id);
    if (!box) return [];
    const element = document.elements![id]!;
    const corners: readonly Corner[] = !element.line ? CORNERS : element.line.rising ? ["ne", "sw"] : ["nw", "se"];
    return [{ ...box, id, handles: handles && resizable(element) ? corners : [], ...(lines.has(id) && { ends: lines.get(id)! }) }];
  });
}

export function chosenOf(document: Contents, page: Page | undefined, pieces: Piece[], selected: string[]): Chosen[] {
  const nodes = new Map(pieces.map(({ node }) => [node.id, node]));
  return selected.flatMap((id) => {
    const node = nodes.get(id);
    if (!node) return [];
    const element = document.elements![id]!;
    const { fill, stroke, radius } = node as Look & { radius?: number };
    return [{ ...element, id, fill, stroke, radius, screen: !!element.frame && !!page?.children?.includes(id) }];
  });
}

export const targetsOf = (document: Contents, pieces: Piece[], selected: string[]): string[] => [
  ...outermost(pieces, selected),
  ...selected.filter((id) => !document.elements?.[id]),
];

export const resizable = ({ instance }: Element) => !instance;
