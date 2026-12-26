import type { Color, Contents, Element, Page } from "../../render/document.ts";
import { around, type Node, type Rect, resolve } from "../../render/scene.ts";

export type Point = { x: number; y: number };

type Group = Rect & { id: string; type: "group"; origin: Point };

export type Piece = { node: Node | Group; seen: Rect; within: string[]; holds: boolean; lockedAbove: () => Piece[] };

export type Outline = Rect & { id: string; handles: boolean };

export type Chosen = Element & { id: string; fill?: Color; screen: boolean; resizable: boolean };

export function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

export const shifted = (node: Node, dx: number, dy: number): Node => ({ ...node, x: node.x + dx, y: node.y + dy });

export const holds = ({ frame, rectangle }: Element): boolean => !!(frame || rectangle);

export const isScreen = ({ frame }: Element, within: string[]): boolean => !!frame && within.length === 0;

function split(document: Contents, nodes: Node[], ancestors: Map<string, string[]>, clip?: Rect): (Piece & { node: Node })[] {
  return nodes.flatMap((node) => {
    const seen = clip ? overlap(node, clip) : node;
    const inside = node.type === "frame" ? node.children.filter(({ id }) => node.locked || id !== node.id) : [];
    return [
      { node, seen, within: ancestors.get(node.id)!, holds: holds(document.elements![node.id]!), lockedAbove: () => [] },
      ...split(document, inside, ancestors, seen),
    ];
  });
}

export const paints = ({ node }: Piece) => node.type !== "group" && (!("fill" in node) || !!node.fill?.a);

function selectable(pieces: (Piece & { node: Node })[]): Piece[] {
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

function groupPieces(document: Contents, page: Page, nodes: Node[]) {
  const ancestors = new Map<string, string[]>();
  const groups: Piece[] = [];
  const boxes = new Map<string, Rect>();
  const enclosing = new Map<string, string[]>();
  const visit = (ids: string[] | null, origin: Point, within: string[], inside: string[], locked: boolean) => {
    for (const id of ids ?? []) {
      const element = document.elements![id]!;
      if (element.hidden) continue;
      const at = { x: origin.x + element.x, y: origin.y + element.y };
      const fixed = locked || element.locked;
      ancestors.set(id, within);
      enclosing.set(id, inside);
      if (element.group && !fixed) {
        const node = { ...at, width: 0, height: 0, id, type: "group" as const, origin: at };
        groups.push({ node, seen: { ...at, width: 0, height: 0 }, within, holds: false, lockedAbove: () => [] });
      }
      visit(element.children, at, [...within, id], element.group ? [...inside, id] : element.frame ? [] : inside, fixed);
    }
  };
  const surround = (nodes: Node[]) => {
    for (const node of nodes) {
      for (const id of enclosing.get(node.id)!) boxes.set(id, around([boxes.get(id) ?? node, node])!);
      if (node.type === "frame") surround(node.children.filter(({ id }) => id !== node.id));
    }
  };
  visit(page.children, { x: 0, y: 0 }, [], [], false);
  surround(nodes);
  return { ancestors, groups: groups.map((piece) => ({ ...piece, node: { ...piece.node, ...boxes.get(piece.node.id) } })) };
}

export function piecesOf(document: Contents, page?: Page): Piece[] {
  try {
    if (!page) return [];
    const nodes = resolve(document, page);
    const { ancestors, groups } = groupPieces(document, page, nodes);
    const pieces = new Map<string, Piece[]>(groups.map((piece) => [piece.node.id, [piece]]));
    for (const piece of selectable(split(document, nodes, ancestors))) pieces.set(piece.node.id, [...(pieces.get(piece.node.id) ?? []), piece]);
    return [...ancestors.keys()].flatMap((id) => pieces.get(id) ?? []);
  } catch {
    return [];
  }
}

export function drawnIn(pieces: Piece[], whole = false): Map<string, Node[]> {
  const types = new Map(pieces.map(({ node }) => [node.id, node.type]));
  const drawn = new Map<string, Node[]>();
  for (const { node, within } of pieces) {
    if (node.type === "group") continue;
    const unclipped = within.slice(within.lastIndexOf(within.filter((id) => types.get(id) === "frame").at(-1) ?? "") + 1);
    for (const id of [node.id, ...unclipped.filter((id) => whole || types.get(id) === "group")]) {
      const nodes = drawn.get(id);
      if (nodes) nodes.push(node);
      else drawn.set(id, [node]);
    }
  }
  return drawn;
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

export const isAt = ({ node, seen }: Piece, at: Point): boolean => node.type !== "group" && contains(seen, at) && covers(node, at);

export const piecesAt = (pieces: Piece[], at: Point): Piece[] => pieces.filter((piece) => isAt(piece, at));

export const holdersAt = (pieces: Piece[], at: Point): Piece[] => piecesAt(pieces, at).filter(({ holds }) => holds);

export const isCovered = ({ lockedAbove }: Piece, at: Point, carried: Set<string>): boolean =>
  piecesAt(lockedAbove(), at).some(({ within }) => !within.some((id) => carried.has(id)));

type UnitOf = (piece: Piece) => string;

const itself: UnitOf = ({ node }) => node.id;

export function unitsIn(pieces: Piece[], selected: string[], entering = false): UnitOf {
  const roots = new Set(outermost(pieces, selected));
  const opened = new Set(pieces.filter(({ node }) => roots.has(node.id)).flatMap(({ node, within }) => (entering ? [...within, node.id] : within)));
  const closed = new Set(pieces.filter(({ node }) => node.type === "group" && !opened.has(node.id)).map(itself));
  return ({ node, within }) => within.find((id) => closed.has(id)) ?? node.id;
}

export function elementAt(pieces: Piece[], at: Point, unitOf = itself): string | undefined {
  const pressed = piecesAt(pieces, at).at(-1);
  return pressed && unitOf(pressed);
}

export function groupAround(pieces: Piece[], at: Point, selected: string[]): string | undefined {
  const wanted = new Set(selected);
  const front = piecesAt(pieces, at).at(-1);
  const isAround = ({ node, within }: Piece) => node.type === "group" && wanted.has(node.id) && contains(node, at) && (!front || within.includes(front.node.id));
  return pieces.filter(isAround).at(-1)?.node.id;
}

export const encloses = (area: Rect, { x, y, width, height }: Rect) =>
  x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height;

export function enclosed(pieces: Piece[], area: Rect, unitOf: UnitOf): string[] {
  const visible = pieces.filter(({ seen }) => seen.width > 0 && seen.height > 0);
  const outside = new Set(visible.filter(({ seen }) => !encloses(area, seen)).map(unitOf));
  return outermost(pieces, visible.map(unitOf).filter((id) => !outside.has(id)));
}

export const toggled = (selected: string[], id: string): string[] =>
  selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id];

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
    return box ? [{ ...(document.elements![id]!.group ? neat(box) : box), id, handles: handles && resizable(document, id, box) }] : [];
  });
}

function neat({ x, y, width, height }: Rect): Rect {
  const rounded = (value: number) => Math.round(value * 1e3) / 1e3;
  return { x: rounded(x), y: rounded(y), width: rounded(width), height: rounded(height) };
}

export function chosenOf(document: Contents, page: Page | undefined, pieces: Piece[], selected: string[]): Chosen[] {
  const nodes = new Map(pieces.map(({ node }) => [node.id, node]));
  return selected.flatMap((id) => {
    const node = nodes.get(id);
    if (!node) return [];
    const element = document.elements![id]!;
    const screen = !!element.frame && !!page?.children?.includes(id);
    return [{ ...element, ...(element.group && neat(boxOf(element, node))), id, fill: "fill" in node ? node.fill : undefined, screen, resizable: resizable(document, id, node) }];
  });
}

export function boxOf({ x, y, width, height }: Element, node: Piece["node"]): Rect {
  if (node.type !== "group") return { x, y, width, height };
  return { x: x + node.x - node.origin.x, y: y + node.y - node.origin.y, width: node.width, height: node.height };
}

export const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

export const targetsOf = (document: Contents, pieces: Piece[], selected: string[]): string[] => [
  ...outermost(pieces, selected),
  ...selected.filter((id) => !document.elements?.[id]),
];

export function menuTargets(document: Contents, pieces: Piece[], ids: string[]): string[] {
  const targets = targetsOf(document, pieces, ids);
  return targets.length > 0 ? targets : ids;
}

const insideOf = (document: Contents, id: string): string[] =>
  (document.elements![id]!.children ?? []).flatMap((child) => [child, ...insideOf(document, child)]);

function resizable(document: Contents, id: string, { width, height }: Rect): boolean {
  const { instance, group } = document.elements![id]!;
  if (!group) return !instance;
  return width > 0 && height > 0 && insideOf(document, id).every((id) => !document.elements![id]!.locked && !document.elements![id]!.instance);
}
