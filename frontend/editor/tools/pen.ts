import type { Contents, Element, Page, Point, Vertex } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { boxed, fitted, isFlat, nearestOn, type PathShape, sidesOf, split } from "../../render/path.ts";
import type { Queued, QueuedRevision } from "../../sync/editing.ts";
import { pressOn, SMALLEST_DRAG } from "./frames.ts";
import { cursorTo, fixed, type Held, type Rects, withRects } from "./gestures.ts";
import { frameAt, LINE_REACH, type Piece } from "./selection.ts";
import { type Drawn, NEW_STROKE, withDrawn } from "./shapes.ts";

export type Which = { index: number; of: number };

export type Pen = { drawing?: { id: string; parent?: string; start: Vertex }; point?: Which };

export type Target = { id: string; origin: Point; shape: PathShape; half: number; live: boolean; point?: number };

type HandleSide = "before" | "after";

export type PathEdit =
  | { add: Vertex }
  | { closed: boolean }
  | { split: number; t: number; of: number; to?: Point }
  | { at: Which | "last"; move: Partial<Point> }
  | { at: Which | "last"; side: HandleSide; bend?: Point }
  | { at: Which | "last"; smooth: boolean }
  | { at: Which | "last"; remove: true };

type Grab =
  | { on: "start"; id: string; parent?: Point & { id: string } }
  | { on: "add" }
  | { on: "close" }
  | { on: "point"; index: number }
  | { on: "handle"; index: number; side: HandleSide }
  | { on: "side"; index: number; t: number };

export type PenPress = { from: Point; to: Point; moved: boolean; grab: Grab; of: number };

export type Step = { pen?: Pen; selected?: string[]; create?: Drawn & { id: string }; edit?: PathEdit };

const POINT_REACH = 6;

const encloses = (points: Vertex[]) => points.length > 2 || (points.length === 2 && points.some(({ before, after }) => before || after));

export const canClose = ({ points }: PathShape) => encloses(points);

const shapeOf = ({ path, ...box }: Element): PathShape | undefined => (path ? fitted(path, box) : undefined);

export function targetOf(document: Contents, pieces: Piece[], selected: string[], { drawing, point }: Pen): Target | undefined {
  if (drawing && !document.elements?.[drawing.id]) {
    const parent = pieces.find(({ node }) => node.id === drawing.parent)?.node;
    if (drawing.parent !== undefined && !parent) return undefined;
    const origin = { x: parent?.x ?? 0, y: parent?.y ?? 0 };
    return { id: drawing.id, origin, shape: { points: [drawing.start], closed: false }, half: 0, live: true, point: 0 };
  }
  const node = selected.length === 1 ? pieces.find(({ node }) => node.id === selected[0])?.node : undefined;
  const element = node && document.elements![node.id]!;
  const shape = element && shapeOf(element);
  if (node?.type !== "path" || !shape) return undefined;
  const live = !!drawing && !shape.closed;
  const count = shape.points.length;
  return {
    id: node.id,
    origin: { x: node.x - element.x, y: node.y - element.y },
    shape,
    half: (node.stroke?.width ?? 0) / 2,
    live,
    point: live ? count - 1 : point?.of === count ? point.index : undefined,
  };
}

export function startOrder() {
  let at = 0;
  return {
    placed(revision: number) {
      at = revision;
    },
    isLast: ({ drawing }: Pen, revision: number) => !!drawing && revision === at,
    undone(before: number, after: number) {
      const changes = before - at;
      at = after - (changes - 1);
    },
  };
}

export const pointKept = (document: Contents, [id]: string[], pen: Pen): Pen =>
  pen.point?.of === document.elements?.[id ?? ""]?.path?.points?.length ? pen : { ...pen, point: undefined };

export const isStarting = (target: Target | undefined) => target?.shape.points.length === 1;

const placed = (at: Vertex, change: (spot: Point) => Point): Vertex => ({
  ...at,
  ...change(at),
  ...(at.before && { before: change(at.before) }),
  ...(at.after && { after: change(at.after) }),
});

const toward = (from: Point, to: Point): Point | undefined => {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return length > 1e-6 ? { x: (to.x - from.x) / length, y: (to.y - from.y) / length } : undefined;
};

export const distance = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y);

export const beyond = (from: Point, way: Point, by: number): Point => ({ x: from.x + way.x * by, y: from.y + way.y * by });

export function smoothed({ points, closed }: PathShape, index: number): Vertex {
  const at = points[index]!;
  const [previous, next] = [points[index - 1] ?? (closed ? points.at(-1) : undefined), points[index + 1] ?? (closed ? points[0] : undefined)];
  const way =
    toward(at.before ?? at, at.after ?? at) ??
    toward(previous ?? at, next ?? at) ??
    (({ x, y }) => ({ x: -y, y: x }))(toward(previous ?? at, at) ?? { x: 0, y: -1 });
  const length = (handle: Point | null | undefined, beside: Point | undefined) => distance(at, handle ?? at) || distance(at, beside ?? at) / 3;
  const [before, after] = [length(at.before, previous), length(at.after, next)];
  if (!before && !after) return at;
  return { ...at, smooth: true, before: beyond(at, way, -(before || after)), after: beyond(at, way, after || before) };
}

function bent(at: Vertex, side: HandleSide, to: Point | undefined): Vertex {
  if (!to) return { ...at, [side]: undefined, smooth: false };
  const other = side === "before" ? "after" : "before";
  const [opposite, way] = [at[other], toward(to, at)];
  return { ...at, [side]: to, ...(at.smooth && opposite && way && { [other]: beyond(at, way, distance(at, opposite)) }) };
}

function parted({ points, closed }: PathShape, index: number, t: number, to: Point | undefined): PathShape {
  const [first, second] = split(sidesOf({ points, closed })[index]!, t);
  const { x, y } = second[0];
  const [from, end] = [index, (index + 1) % points.length];
  const curved = first.length === 4 && second.length === 4;
  const added: Vertex = curved ? { x, y, before: first[2], after: second[1], smooth: true } : { x, y, smooth: false };
  const [dx, dy] = [(to?.x ?? x) - x, (to?.y ?? y) - y];
  const around = points.map((at, i) => ({
    ...at,
    ...(curved && i === from && at.after && { after: first[1] }),
    ...(curved && i === end && at.before && { before: second[2] }),
  }));
  const moved = placed(added, (spot) => ({ x: spot.x + dx, y: spot.y + dy }));
  return { closed, points: [...around.slice(0, index + 1), moved, ...around.slice(index + 1)] };
}

export function edited(shape: PathShape, edit: PathEdit): PathShape {
  const { points, closed } = shape;
  if ("add" in edit) return closed ? shape : { closed, points: [...points, edit.add] };
  if ("closed" in edit) return edit.closed === closed || (edit.closed && !encloses(points)) ? shape : { points, closed: edit.closed };
  if ("split" in edit) return edit.of === points.length ? parted(shape, edit.split, edit.t, edit.to) : shape;
  const index = edit.at === "last" ? points.length - 1 : edit.at.of === points.length ? edit.at.index : -1;
  const at = points[index];
  if (!at) return shape;
  const change = (): Vertex[] => {
    if ("remove" in edit) return [];
    if ("side" in edit) return [bent(at, edit.side, edit.bend)];
    if ("smooth" in edit) return [edit.smooth ? smoothed(shape, index) : { ...at, smooth: false }];
    const [dx, dy] = [(edit.move.x ?? at.x) - at.x, (edit.move.y ?? at.y) - at.y];
    return [placed(at, (spot) => ({ x: spot.x + dx, y: spot.y + dy }))];
  };
  const next = [...points.slice(0, index), ...change(), ...points.slice(index + 1)];
  return { points: next, closed: closed && encloses(next) };
}

function grabAt({ origin, shape, half, live, point }: Target, at: Point, zoom: number): Grab | undefined {
  const spot = { x: at.x - origin.x, y: at.y - origin.y };
  const { points } = shape;
  const handles = point === undefined ? [] : (["before", "after"] as const).map((side) => ({ grab: { on: "handle", index: point, side } as const, at: points[point]![side] }));
  const near = [...points.map((at, index) => ({ grab: { on: "point", index } as const, at })), ...handles]
    .flatMap(({ grab, at }) => (at ? [{ grab, away: distance(at, spot) * zoom }] : []))
    .filter(({ away }) => away <= POINT_REACH)
    .sort((a, b) => a.away - b.away)[0]?.grab;
  if (near) return live && near.on === "point" && near.index === 0 && encloses(points) ? { on: "close" } : near;
  if (points.length > 1) {
    const { side, t, distance } = nearestOn(shape, spot);
    if (distance <= Math.max(LINE_REACH / zoom, half)) return t > 0 && t < 1 ? { on: "side", index: side, t } : { on: "point", index: (side + t) % points.length };
  }
  return live ? { on: "add" } : undefined;
}

export function penPressAt(target: Target | undefined, pieces: Piece[], at: Point, zoom: number, id: string): PenPress {
  const start = { from: at, to: at, moved: false, of: target?.shape.points.length ?? 0 };
  const grab = target && grabAt(target, at, zoom);
  if (grab) return { ...start, grab };
  const parent = frameAt(pieces, at);
  return { ...start, grab: { on: "start", id, ...(parent && { parent: { id: parent.id, x: parent.x, y: parent.y } }) } };
}

export type PenHeld = Held<PenPress> & { page: string; pen?: Pen };

export const pressedWith = <P extends { page: string; pen?: Pen }>(pressed: P | undefined, pen: Pen | undefined, page: string | undefined) =>
  pen && pressed?.pen === pen ? pressOn(pressed, page) : undefined;

export const pulledTo = (held: PenHeld, to: Point): PenHeld => ({ ...held, ...cursorTo(held, to) });

function vertexFrom(origin: Point, { from, to, moved }: PenPress, zoom: number): Vertex {
  const at = { x: Math.round(from.x - origin.x), y: Math.round(from.y - origin.y) };
  if (!moved || distance(from, to) * zoom < SMALLEST_DRAG) return { ...at, smooth: false };
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  return { ...at, before: { x: at.x - dx, y: at.y - dy }, after: { x: at.x + dx, y: at.y + dy }, smooth: true };
}

export const newPath = (drawing: NonNullable<Pen["drawing"]>, shape: PathShape): Drawn & { id: string } => {
  const { path, ...box } = boxed(shape);
  return { ...box, id: drawing.id, ...(drawing.parent !== undefined && { parent: drawing.parent }), path: { ...path, stroke: NEW_STROKE, opacity: 100 } };
};

function stepWith(target: Target, pen: Pen, edit?: PathEdit): Step {
  if (!edit || !isStarting(target)) return { pen, edit };
  const drawing = pen.drawing!;
  const shape = edited(target.shape, edit);
  const [start, next] = shape.points;
  if (next) return { pen: { drawing }, create: newPath(drawing, shape) };
  return start ? { pen: { drawing: { ...drawing, start } } } : { pen: {}, selected: [] };
}

export function stepOf(target: Target | undefined, pen: Pen, press: PenPress, zoom: number): Step {
  const { grab, from, to, moved, of } = press;
  if (grab.on === "start") {
    const start = vertexFrom(grab.parent ?? { x: 0, y: 0 }, press, zoom);
    return { selected: [grab.id], pen: { drawing: { id: grab.id, parent: grab.parent?.id, start } } };
  }
  if (!target) return { pen: {} };
  const { shape, origin, live } = target;
  if (of !== shape.points.length) return { pen };
  const pulled = (at: Point) => ({ x: Math.round(at.x + to.x - from.x), y: Math.round(at.y + to.y - from.y) });
  if (grab.on === "add") {
    const [next, last] = [vertexFrom(origin, press, zoom), shape.points.at(-1)!];
    return next.x === last.x && next.y === last.y ? { pen } : stepWith(target, pen, { add: next });
  }
  if (grab.on === "close") return { pen: { ...pen, point: { index: 0, of } }, edit: { closed: true } };
  if (grab.on === "side") {
    const side = sidesOf(shape)[grab.index];
    if (!side) return { pen };
    const on = split(side, grab.t)[1][0];
    return { pen: { point: { index: grab.index + 1, of: of + 1 } }, edit: { split: grab.index, t: grab.t, of, ...(moved && { to: pulled(on) }) } };
  }
  const at = { index: grab.index, of };
  const point = shape.points[grab.index]!;
  const grabbed = grab.on === "point" ? point : point[grab.side];
  if (!grabbed) return { pen };
  const next = live && grab.index === of - 1 ? pen : { point: at };
  if (!moved) return { pen: next };
  if (grab.on === "point") return stepWith(target, next, { at, move: pulled(grabbed) });
  const bend = { x: grabbed.x + to.x - from.x, y: grabbed.y + to.y - from.y };
  return stepWith(target, next, { at, side: grab.side, ...(distance(point, bend) * zoom >= SMALLEST_DRAG && { bend }) });
}

export const pointOf = ({ live, point, shape }: Target): Which | "last" | undefined => (live ? "last" : point === undefined ? undefined : { index: point, of: shape.points.length });

function without(target: Target, pen: Pen): Step | undefined {
  const at = pointOf(target);
  return at && stepWith(target, target.live ? pen : {}, { at, remove: true });
}

export function commanded(command: string | undefined, target: Target | undefined, pen: Pen | undefined): Step | undefined {
  if (!target || !pen || !command) return undefined;
  if (command === "delete") return without(target, pen) ?? { pen };
  return isStarting(target) ? { pen } : undefined;
}

export function leaving(target: Target | undefined): Step | undefined {
  if (isStarting(target)) return { pen: {}, selected: [] };
  return target?.live ? { pen: { point: { index: target.point!, of: target.shape.points.length } } } : undefined;
}

export function closing({ shape, point }: Target, pen: Pen, closed: boolean): Step {
  if (closed === shape.closed) return { pen };
  const chosen = point === undefined ? {} : { point: { index: point, of: shape.points.length } };
  return { pen: closed ? { ...pen, ...chosen } : chosen, edit: { closed } };
}

const reboxed = (before: PathShape, after: PathShape): Rects[string] => ({
  ...fixed(boxed(before), boxed(after)),
  ...(isFlat(after, "width") && { widthBy: "" }),
  ...(isFlat(after, "height") && { heightBy: "" }),
});

export const rectsOf = ({ id, shape }: Target, edit: PathEdit): Rects => ({ [id]: reboxed(shape, edited(shape, edit)) });

export function stepped(document: Contents, page: Page, target: Target | undefined, { create, edit }: Step): Contents {
  if (create) return withDrawn(document, page, create);
  return target && edit ? withRects(document, rectsOf(target, edit)) : document;
}

type Send = {
  change: (revision: QueuedRevision, changes: Rects) => Promise<number>;
  remove: (revision: QueuedRevision, ids: string[]) => Promise<number>;
};

export function savePath(id: string, edit: PathEdit, { change, remove }: Send) {
  return async ({ document, revision }: Queued<{ document: LaidOut }>): Promise<number> => {
    const element = document.elements?.[id];
    const shape = element && shapeOf(element);
    const next = shape && edited(shape, edit);
    if (!next || next === shape) return revision;
    return next.points.length > 1 ? change(revision, { [id]: reboxed(shape, next) }) : remove(revision, [id]);
  };
}
