import type { Color, Contents, Element, Page } from "../../render/document.ts";
import type { Letters } from "../../render/paragraph.ts";
import { around, type Node, type Rect, resolve } from "../../render/scene.ts";

export type Point = { x: number; y: number };

export type Piece = { node: Node; seen: Rect; within: string[]; holds: boolean; lockedAbove: () => Piece[] };

export type Outline = Rect & { id: string; handles: boolean };

export type Chosen = Element & { id: string; fill?: Color; letters?: Letters; screen: boolean };

function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

function ancestorsIn(document: Contents, page: Page): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const visit = (ids: string[] | null, within: string[]) => {
    for (const id of ids ?? []) {
      found.set(id, within);
      visit(document.elements![id]!.children, [...within, id]);
    }
  };
  visit(page.children, []);
  return found;
}

function split(document: Contents, nodes: Node[], ancestors: Map<string, string[]>, clip?: Rect): Piece[] {
  return nodes.flatMap((node) => {
    const seen = clip ? overlap(node, clip) : node;
    const inside = node.type === "frame" ? node.children.filter(({ id }) => node.locked || id !== node.id) : [];
    const { frame, rectangle } = document.elements![node.id]!;
    return [
      { node, seen, within: ancestors.get(node.id)!, holds: !!(frame || rectangle), lockedAbove: () => [] },
      ...split(document, inside, ancestors, seen),
    ];
  });
}

export const paints = ({ node }: Piece) => !("fill" in node) || !!node.fill?.a;

function selectable(pieces: Piece[]): Piece[] {
  const locked: Piece[] = [];
  const found: Piece[] = [];
  for (const piece of [...pieces].reverse()) {
    const { node, holds } = piece;
    const above = locked.length;
    const lockedAbove = () => locked.slice(0, above).filter(({ within }) => !within.includes(node.id));
    if (!node.locked) found.push(holds ? { ...piece, lockedAbove } : piece);
    else if (paints(piece)) locked.push(piece);
  }
  return found.reverse();
}

export function piecesOf(document: Contents, page?: Page): Piece[] {
  try {
    return page ? selectable(split(document, resolve(document, page), ancestorsIn(document, page))) : [];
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

export const isAt = ({ node, seen }: Piece, at: Point): boolean => contains(seen, at) && covers(node, at);

export const piecesAt = (pieces: Piece[], at: Point): Piece[] => pieces.filter((piece) => isAt(piece, at));

export const holdersAt = (pieces: Piece[], at: Point): Piece[] => piecesAt(pieces, at).filter(({ holds }) => holds);

export const isCovered = ({ lockedAbove }: Piece, at: Point, carried = new Set<string>()): boolean =>
  piecesAt(lockedAbove(), at).some(({ within }) => !within.some((id) => carried.has(id)));

export const holderAt = (pieces: Piece[], at: Point): Node | undefined =>
  holdersAt(pieces, at)
    .filter((holder) => holder.node.type === "frame" && !isCovered(holder, at))
    .at(-1)?.node;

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
    const letters = element.text && node.type === "text" ? node : undefined;
    const fill = "fill" in node ? node.fill : letters?.color;
    return [{ ...element, id, fill, letters, screen: !!element.frame && !!page?.children?.includes(id) }];
  });
}

export const targetsOf = (document: Contents, pieces: Piece[], selected: string[]): string[] => [
  ...outermost(pieces, selected),
  ...selected.filter((id) => !document.elements?.[id]),
];

export const resizable = ({ instance }: Element) => !instance;
