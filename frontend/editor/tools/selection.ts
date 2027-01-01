import type { Color, Contents, Element, Page } from "../../render/document.ts";
import { type LaidOut, laidOut } from "../../render/layout.ts";
import type { Engine, Letters } from "../../render/paragraph.ts";
import { besides, crosses, encircles, inkedAt, isDeepIn, nearestOn, placed } from "../../render/path.ts";
import { around, endsOf, grown, type Look, MITER_LIMIT, type Node, type Point, type Rect, resolve, type Spacing } from "../../render/scene.ts";

export type { Point };

type Group = Rect & { id: string; type: "group"; origin: Point };

export const CORNERS = ["nw", "ne", "sw", "se"] as const;
export type Corner = (typeof CORNERS)[number];

export type Piece = { node: Node | Group; clip?: Rect; seen: Rect; within: string[]; holds: boolean; flows: boolean; lockedAbove: () => Piece[] };

export type Outline = Rect & { id: string; handles: readonly Corner[]; ends?: [Point, Point] };

export type Chosen = Element & { id: string; fill?: Color; stroke?: Look["stroke"]; radius?: number; letters?: Letters; spacing?: Spacing; mode: string; screen: boolean; laid: boolean; resizable: boolean };

export const LINE_REACH = 4;
// 描画は 32 ビットの小数で行うので、これより薄い図形は、幅のない線として描かれる。
const THINNEST = 1e-6;

export function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

export function pull(start: number, length: number, from: number, size: number): number {
  const [least, most] = [from - start, from + size - start - length].sort((a, b) => a - b) as [number, number];
  return least > 0 ? Math.ceil(least) : most < 0 ? Math.floor(most) : 0;
}

export function movedBy(node: Node, { dx, dy }: { dx: number; dy: number }): Node {
  const by = <T extends Point>(at: T): T => ({ ...at, x: at.x + dx, y: at.y + dy });
  if (node.type === "line") return { ...by(node), ends: [by(node.ends[0]), by(node.ends[1])] };
  if (node.type === "path") return { ...by(node), ...placed(node, by) };
  if (node.type === "combined") return { ...by(node), contours: node.contours.map((contour) => placed(contour, by)) };
  return node.type === "polygon" ? { ...by(node), corners: node.corners.map(by) } : by(node);
}

export const holds = ({ frame, rectangle, ellipse, polygon }: Element): boolean => !!(frame || rectangle || ellipse || polygon);

export const flows = (element: Element | undefined): boolean => !!element?.frame?.layout;

export const isScreen = ({ frame }: Element, within: string[]): boolean => !!frame && within.length === 0;

function split(document: Contents, nodes: Node[], ancestors: Map<string, string[]>, clip?: Rect): (Piece & { node: Node })[] {
  return nodes.flatMap((node) => {
    const seen = clip ? overlap(node, clip) : node;
    const inside = node.type === "frame" ? node.children.filter(({ id }) => node.locked || id !== node.id) : [];
    const element = document.elements![node.id]!;
    return [
      { node, clip, seen, within: ancestors.get(node.id)!, holds: holds(element), flows: flows(element), lockedAbove: () => [] },
      ...split(document, inside, ancestors, seen),
    ];
  });
}

export function paints({ node }: Piece): boolean {
  if (node.type === "group") return false;
  if (node.type === "text" || node.type === "image") return true;
  if (node.type === "frame") return !!node.fill?.a;
  const isLine = node.type === "line" || (node.type === "path" && !node.closed && !node.fill);
  return node.opacity > 0 && !!(isLine ? node.stroke?.color : node.fill)?.a;
}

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
        groups.push({ node, seen: { ...at, width: 0, height: 0 }, within, holds: false, flows: false, lockedAbove: () => [] });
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

export function piecesOf(document: LaidOut, page?: Page): Piece[] {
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

export const modeIn = ({ elements, mode }: Contents, page: Page | undefined, path: string[]): string =>
  path.reduce((above, id) => elements![id]!.frame?.mode || above, page?.mode || mode);

export function placedIn(mode: string, document: Contents, placed: { [id: string]: Element }, engine?: Engine): [LaidOut, Page] {
  const page = { id: "", name: "", mode, children: Object.keys(placed) };
  return [laidOut({ ...document, elements: { ...document.elements, ...placed }, pages: [...document.pages!, page] }, engine), page];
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

export const contains = (rect: Rect, { x, y }: Point) => x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;

function outlined(points: Point[], by: number): Point[] {
  const length = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y);
  const normals = points.map((from, i) => {
    const to = points[(i + 1) % points.length]!;
    return { x: (to.y - from.y) / length(from, to), y: (from.x - to.x) / length(from, to) };
  });
  return points.flatMap((at, i) => {
    const [before, after] = [normals.at(i - 1)!, normals[i]!];
    const bend = 1 + before.x * after.x + before.y * after.y;
    const pointed = (bend / 2) * MITER_LIMIT ** 2 >= 1;
    const tips = pointed ? [{ x: (before.x + after.x) / bend, y: (before.y + after.y) / bend }] : [before, after];
    return tips.map(({ x, y }) => ({ x: at.x + x * by, y: at.y + y * by }));
  });
}

const edgesOf = (corners: Point[]) =>
  corners.map((from, i) => {
    const to = corners[(i + 1) % corners.length]!;
    return (at: Point) => ((to.x - from.x) * (at.y - from.y) - (to.y - from.y) * (at.x - from.x)) / Math.hypot(to.x - from.x, to.y - from.y);
  });

const holdsPoint = (corners: Point[], at: Point) => edgesOf(corners).every((depthOf) => depthOf(at) >= 0);

function trimmed(area: Point[], corners: Point[], inset: number): Point[] {
  return edgesOf(corners).reduce(
    (left, depthOf) =>
      left.flatMap((at, i) => {
        const next = left[(i + 1) % left.length]!;
        const [here, there] = [depthOf(at) - inset, depthOf(next) - inset];
        const share = here / (here - there);
        const crossing = here > 0 === there > 0 ? [] : [{ x: at.x + (next.x - at.x) * share, y: at.y + (next.y - at.y) * share }];
        return here > 0 ? [at, ...crossing] : crossing;
      }),
    area,
  );
}

function fromEllipse(x: number, y: number, width: number, height: number): number {
  const distance = (angle: number) => Math.hypot(Math.abs(x) - width * Math.cos(angle), Math.abs(y) - height * Math.sin(angle));
  let [low, high] = [0, Math.PI / 2];
  for (let i = 0; i < 30; i++) {
    const third = (high - low) / 3;
    if (distance(low + third) < distance(high - third)) high -= third;
    else low += third;
  }
  return distance(low);
}

const strokeOf = (node: Node) => ("stroke" in node && node.opacity > 0 && node.stroke?.color.a ? node.stroke : undefined);

function covers(node: Node, at: Point, zoom: number, inset = 0): boolean {
  const { x, y, width, height } = node;
  const stroke = strokeOf(node);
  const outside = (stroke?.width ?? 0) / 2 - inset;
  if (node.type === "path" || node.type === "combined") {
    const contours = node.type === "path" ? [node] : node.contours;
    const reach = Math.max(LINE_REACH / zoom, outside * MITER_LIMIT);
    if (at.x < x - reach || at.y < y - reach || at.x > x + width + reach || at.y > y + height + reach) return false;
    const open = node.type === "path" && !node.closed;
    if ((!open || node.fill) && encircles(contours, at)) return true;
    return (outside > 0 && contours.some((contour) => inkedAt(contour, at, outside, MITER_LIMIT))) || (open && nearestOn(node, at).distance <= LINE_REACH / zoom);
  }
  if (node.type === "line" || Math.min(width, height) < THINNEST) {
    const { along, distance } = besides(at, ...(node.type === "line" ? node.ends : endsOf(node, false)));
    return (node.type === "line" && distance * zoom <= LINE_REACH) || (along >= 0 && along <= 1 && distance < outside);
  }
  if (node.type === "polygon") {
    return (contains(node, at) && holdsPoint(node.corners, at)) || (outside > 0 && holdsPoint(outlined(node.corners, outside), at));
  }
  if (!contains(grown(node, stroke), at)) return false;
  if (node.type === "ellipse") {
    const [dx, dy] = [at.x - x - width / 2, at.y - y - height / 2];
    const inside = Math.hypot(dx / (width / 2), dy / (height / 2)) <= 1;
    return fromEllipse(dx, dy, width / 2, height / 2) * (inside ? -1 : 1) <= outside;
  }
  const rounded = node.type === "rectangle" ? Math.min(node.radius, width / 2, height / 2) : 0;
  const dx = Math.max(x + rounded - at.x, at.x - (x + width - rounded), 0);
  const dy = Math.max(y + rounded - at.y, at.y - (y + height - rounded), 0);
  return rounded === 0 || Math.hypot(dx, dy) <= Math.max(0, rounded + outside);
}

function reaches(range: Rect, node: Node, inset = 0): boolean {
  if (Math.min(node.width, node.height) < THINNEST) return true;
  if (node.type === "path" || node.type === "combined") {
    const contours = node.type === "path" ? [node] : node.contours;
    if (node.type === "path" && !node.closed && !node.fill) return crosses(node, range);
    const depth = inset - (strokeOf(node)?.width ?? 0) / 2;
    const center = { x: range.x + range.width / 2, y: range.y + range.height / 2 };
    if (depth <= 0) return crosses(contours, range) || encircles(contours, center);
    return isDeepIn(contours, range, depth) || (crosses(contours, range) && !isDeepIn(contours, node, depth));
  }
  const { x, y, width, height } = range;
  const area = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  if (node.type === "line") return edgesOf(node.ends).every((depthOf) => area.some((at) => depthOf(at) > 0));
  if (node.type === "polygon") return trimmed(area, node.corners, Math.max(0, inset - (strokeOf(node)?.width ?? 0) / 2)).length > 0;
  const seen = overlap(node, range);
  const nearest = (start: number, length: number, center: number) => center - Math.abs(Math.min(Math.max(center, start), start + length) - center);
  const at = { x: nearest(seen.x, seen.width, node.x + node.width / 2), y: nearest(seen.y, seen.height, node.y + node.height / 2) };
  return covers(node, at, 1, inset);
}

export function showsIn(range: Rect, node: Node): boolean {
  const seen = overlap(node, range);
  return seen.width >= Math.min(node.width, 1) / 2 && seen.height >= Math.min(node.height, 1) / 2 && reaches(range, node, Math.min(node.width, node.height, 2) / 4);
}

export const isAt = ({ node, clip }: Pick<Piece, "node" | "clip">, at: Point, zoom = Infinity): boolean =>
  node.type !== "group" && (!clip || contains(clip, at)) && covers(node, at, zoom);

export const piecesAt = (pieces: Piece[], at: Point, zoom: number): Piece[] => pieces.filter((piece) => isAt(piece, at, zoom));

export const holdersAt = (pieces: Piece[], at: Point): Piece[] => piecesAt(pieces, at, Infinity).filter(({ holds }) => holds);

export const isCovered = ({ lockedAbove }: Piece, at: Point, carried = new Set<string>()): boolean =>
  piecesAt(lockedAbove(), at, Infinity).some(({ within }) => !within.some((id) => carried.has(id)));

export const painted = (node: Piece["node"], box: Rect = node): Rect => ("stroke" in node && node.stroke ? grown(box, node.stroke) : box);

export const meets = ({ node, seen }: Pick<Piece, "node" | "seen">, other: Node): boolean =>
  node.type !== "group" && showsIn(seen, other) && reaches(painted(node, painted(other)), node);

export function paintedAbove(pieces: Piece[], shape: Piece): Piece[] {
  const outside = pieces.slice(pieces.indexOf(shape) + 1).filter(({ within }) => !within.includes(shape.node.id));
  return [...outside, ...shape.lockedAbove()].filter(paints).map((piece) => ({ ...piece, seen: piece.clip ? overlap(painted(piece.node), piece.clip) : painted(piece.node) }));
}

export const sizeOf = ({ width, height }: Rect) => width * height;

export function holderAt(pieces: Piece[], at: Point, nodeIn: (holder: Piece) => Node): Piece["node"] | undefined {
  let into: Piece | undefined;
  for (const holder of holdersAt(pieces, at)) {
    const placed = nodeIn(holder);
    if (!meets(holder, placed)) continue;
    const endsBehind = !!into && !holder.within.includes(into.node.id);
    const isHidden = () => paintedAbove(pieces, holder).some((piece) => meets(piece, placed));
    const enters = holder.node.type === "frame" ? !isCovered(holder, at) : sizeOf(placed) < sizeOf(holder.node) && (endsBehind || !isHidden());
    if (enters) into = holder;
  }
  return into?.node;
}

export const frameAt = (pieces: Piece[], at: Point): Piece["node"] | undefined =>
  holdersAt(pieces, at)
    .filter((holder) => holder.node.type === "frame" && !isCovered(holder, at))
    .at(-1)?.node;

type UnitOf = (piece: Piece) => string;

const itself: UnitOf = ({ node }) => node.id;

export function unitsIn(pieces: Piece[], selected: string[], entering = false): UnitOf {
  const roots = new Set(outermost(pieces, selected));
  const opened = new Set(pieces.filter(({ node }) => roots.has(node.id)).flatMap(({ node, within }) => (entering ? [...within, node.id] : within)));
  const closed = new Set(pieces.filter(({ node }) => node.type === "group" && !opened.has(node.id)).map(itself));
  return ({ node, within }) => within.find((id) => closed.has(id)) ?? node.id;
}

export function elementAt(pieces: Piece[], at: Point, zoom: number, unitOf = itself): string | undefined {
  const pressed = piecesAt(pieces, at, zoom).at(-1);
  return pressed && unitOf(pressed);
}

export function pathAt(document: Contents, pieces: Piece[], at: Point, zoom: number, pressed: string | undefined): string | undefined {
  const id = elementAt(pieces, at, zoom);
  return id !== undefined && id === pressed && document.elements![id]!.path ? id : undefined;
}

export function groupAround(pieces: Piece[], at: Point, selected: string[], zoom: number): string | undefined {
  const wanted = new Set(selected);
  const front = piecesAt(pieces, at, zoom).at(-1);
  const isAround = ({ node, within }: Piece) => node.type === "group" && wanted.has(node.id) && contains(node, at) && (!front || within.includes(front.node.id));
  return pieces.filter(isAround).at(-1)?.node.id;
}

export const encloses = (area: Rect, { x, y, width, height }: Rect) =>
  x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height;

export const isInSight = ({ node, seen }: Piece): boolean =>
  (["width", "height"] as const).every((side) => seen[side] > 0 || ((node.type === "line" || node.type === "path") && node[side] === 0 && seen[side] === 0));

export function enclosed(pieces: Piece[], area: Rect, unitOf: UnitOf): string[] {
  const visible = pieces.filter(isInSight);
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

export function boxesOf(pieces: Piece[]): Map<string, Rect> {
  const boxes = new Map<string, Rect>();
  for (const { node } of pieces) boxes.set(node.id, around([boxes.get(node.id) ?? node, node])!);
  return boxes;
}

export function outlinesOf(document: Contents, pieces: Piece[], selected: string[], handles: boolean): Outline[] {
  const boxes = boxesOf(pieces);
  const lines = new Map(pieces.flatMap(({ node }) => (node.type === "line" ? [[node.id, node.ends] as const] : [])));
  return selected.flatMap((id) => {
    const box = boxes.get(id);
    if (!box) return [];
    const { line } = document.elements![id]!;
    const corners: readonly Corner[] = !line ? CORNERS : line.rising ? ["ne", "sw"] : ["nw", "se"];
    return [{ ...neat(box), id, handles: handles && resizable(document, id, box) ? corners : [], ...(lines.has(id) && { ends: lines.get(id)! }) }];
  });
}

export function uncovered(document: LaidOut, id: string): LaidOut {
  const holders = new Map(Object.entries(document.elements ?? {}).flatMap(([id, element]) => (element!.children ?? []).map((child) => [child, id] as const)));
  const elements = { ...document.elements };
  const above = (id = ""): string[] => (elements[id] ? [id, ...above(holders.get(id))] : []);
  for (const covering of above(id)) elements[covering] = { ...elements[covering]!, hidden: false, locked: false };
  return { ...document, elements };
}

function neat({ x, y, width, height }: Rect): Rect {
  const rounded = (value: number) => Math.round(value * 1e3) / 1e3;
  return { x: rounded(x), y: rounded(y), width: rounded(width), height: rounded(height) };
}

export function chosenOf(document: LaidOut, page: Page | undefined, pieces: Piece[], selected: string[]): Chosen[] {
  const shown = new Map(pieces.map((piece) => [piece.node.id, piece]));
  const placed = new Set(page?.children);
  const flowing = laidIn(document);
  return selected.flatMap((id) => {
    const piece = shown.get(id);
    if (!piece) return [];
    const { node, within } = piece;
    const element = document.elements![id]!;
    const letters = element.text && node.type === "text" ? node : undefined;
    const { fill = letters?.color, stroke, radius, spacing } = node as Look & { radius?: number; spacing?: Spacing };
    const screen = !!element.frame && placed.has(id);
    return [{ ...element, ...neat(boxOf(document, id, node)), id, fill, stroke, radius, letters, spacing, mode: modeIn(document, page, [...within, id]), screen, laid: flowing.has(id), resizable: resizable(document, id, node) }];
  });
}

export function asDrawn(chosen: Chosen[], drawn: Chosen[]): Chosen[] {
  const elements = new Map(drawn.map((element) => [element.id, element]));
  return chosen.map((element) => elements.get(element.id) ?? element);
}

export function boxOf(document: LaidOut, id: string, node: Piece["node"]): Rect {
  const { instance, x, y, width, height } = document.elements![id]!;
  if (instance) return around(resolve(document, { id: "", name: "", mode: "", children: [id] }))!;
  if (node.type !== "group") return { x, y, width, height };
  return { x: x + node.x - node.origin.x, y: y + node.y - node.origin.y, width: node.width, height: node.height };
}

export const laidIn = ({ elements }: Contents): Set<string> =>
  new Set(Object.values(elements ?? {}).flatMap((element) => (flows(element) && element!.children) || []));

export const movable = (document: Contents, pieces: Piece[], selected: string[]): string[] => {
  const flowing = laidIn(document);
  return outermost(pieces, selected).filter((id) => !flowing.has(id));
};

export const targetsOf = (document: Contents, pieces: Piece[], selected: string[]): string[] => [
  ...outermost(pieces, selected),
  ...selected.filter((id) => !document.elements?.[id]),
];

const insideOf = (document: Contents, id: string): string[] =>
  (document.elements![id]!.children ?? []).flatMap((child) => [child, ...insideOf(document, child)]);

export function ratioOf(document: Contents, { id, type, width, height }: Piece["node"]): { width: number; height: number } | null | undefined {
  if (type !== "group") return document.elements![id]!.image;
  return width + height > 0 && insideOf(document, id).some((inner) => document.elements![inner]!.image) ? { width, height } : undefined;
}

function resizable(document: Contents, id: string, { width, height }: Rect): boolean {
  const { instance, group } = document.elements![id]!;
  if (!group) return !instance;
  return width > 0 && height > 0 && insideOf(document, id).every((id) => !document.elements![id]!.locked && !document.elements![id]!.instance);
}
