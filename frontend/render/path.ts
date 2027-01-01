import type { Point, Vertex } from "./document.ts";
import type { Rect } from "./scene.ts";

export type PathShape = { points: Vertex[]; closed: boolean };

export type Side = [Point, Point] | [Point, Point, Point, Point];

type Line = { points: Point[]; ways: Point[] };

const FLATNESS = 0.01;
const MOST_PIECES = 500;

export const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

export const cents = (value: number) => Math.round(Math.round(value * 1e6) / 1e4) / 100;

const between = (from: Point, to: Point, t: number): Point => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });

export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;

export const sidesOf = ({ points, closed }: PathShape): Side[] =>
  points.slice(0, closed ? undefined : -1).map((from, i) => {
    const to = points[(i + 1) % points.length]!;
    return from.after || to.before ? [from, from.after ?? from, to.before ?? to, to] : [from, to];
  });

export function split(side: Side, t: number): [Side, Side] {
  if (side.length === 2) {
    const at = between(...side, t);
    return [[side[0], at], [at, side[1]]];
  }
  const [from, after, before, to] = side;
  const [a, b, c] = [between(from, after, t), between(after, before, t), between(before, to, t)];
  const [d, e] = [between(a, b, t), between(b, c, t)];
  const at = between(d, e, t);
  return [[from, a, d, at], [at, e, c, to]];
}

function turns([from, after, before, to]: [Point, Point, Point, Point], axis: "x" | "y"): number[] {
  const [p, q, r, s] = [from[axis], after[axis], before[axis], to[axis]];
  const [a, b, c] = [s - 3 * r + 3 * q - p, 2 * (r - 2 * q + p), q - p];
  const root = Math.sqrt(b * b - 4 * a * c);
  const near = -(b + (b < 0 ? -root : root)) / 2;
  return [near / a, c / near].filter((t) => t > 0 && t < 1);
}

const partsOf = (shape: PathShape | PathShape[]): PathShape[] => [shape].flat();

export function extentOf(shape: PathShape | PathShape[]): Rect {
  const [low, high] = [{ x: Infinity, y: Infinity }, { x: -Infinity, y: -Infinity }];
  const include = (axis: "x" | "y", value: number) => {
    low[axis] = Math.min(low[axis], value);
    high[axis] = Math.max(high[axis], value);
  };
  for (const side of partsOf(shape).flatMap(sidesOf)) {
    for (const axis of ["x", "y"] as const) {
      include(axis, side[0][axis]);
      include(axis, side.at(-1)![axis]);
      if (side.length === 4) for (const t of turns(side, axis)) include(axis, split(side, t)[1][0][axis]);
    }
  }
  const [x, y] = [cents(low.x), cents(low.y)];
  return { x, y, width: cents(cents(high.x) - x), height: cents(cents(high.y) - y) };
}

export const isFlat = ({ points, closed }: { points: Vertex[] | null; closed: boolean }, side: "width" | "height") => extentOf({ points: points!, closed })[side] === 0;

export const placed = ({ points, closed }: PathShape, place: (at: Point) => Point): PathShape => ({
  closed,
  points: points.map((at) => ({
    ...place(at),
    ...(at.before && { before: place(at.before) }),
    ...(at.after && { after: place(at.after) }),
    smooth: at.smooth,
  })),
});

const lastFits = new WeakMap<object, { box: Rect; shapes: PathShape[] }>();

function fittedFrom(source: object, wholes: PathShape[], fromOf: () => Rect, { x, y, width, height }: Rect): PathShape[] {
  const last = lastFits.get(source);
  if (last?.box.x === x && last.box.y === y && last.box.width === width && last.box.height === height) return last.shapes;
  const from = fromOf();
  const across = from.width > 0 ? width / from.width : 1;
  const down = from.height > 0 ? height / from.height : 1;
  const shapes = wholes.map((whole) => placed(whole, (at) => ({ x: tidy(x + (at.x - from.x) * across), y: tidy(y + (at.y - from.y) * down) })));
  lastFits.set(source, { box: { x, y, width, height }, shapes });
  return shapes;
}

export function fitted(path: { points: Vertex[] | null; closed: boolean }, box: Rect): PathShape {
  const whole = { points: path.points!, closed: path.closed };
  return fittedFrom(path, [whole], () => extentOf(whole), box)[0]!;
}

export const fittedAll = (combined: { outline: (Vertex[] | null)[] | null; drawn: { width: number; height: number } }, box: Rect): PathShape[] =>
  fittedFrom(combined, combined.outline!.map((points) => ({ points: points!, closed: true })), () => ({ x: 0, y: 0, ...combined.drawn }), box);

export function boxed(shape: PathShape): Rect & { path: PathShape } {
  const path = placed(shape, ({ x, y }) => ({ x: tidy(x), y: tidy(y) }));
  const box = extentOf(path);
  return { ...box, path: placed(path, ({ x, y }) => ({ x: tidy(x - box.x), y: tidy(y - box.y) })) };
}

function flattened(side: Side): Point[] {
  if (side.length === 2) return side;
  const [from, after, before, to] = side;
  const bend = Math.max(Math.hypot(from.x - 2 * after.x + before.x, from.y - 2 * after.y + before.y), Math.hypot(after.x - 2 * before.x + to.x, after.y - 2 * before.y + to.y));
  const pieces = Math.min(MOST_PIECES, Math.ceil(Math.sqrt((0.75 * bend) / FLATNESS))) || 1;
  return Array.from({ length: pieces + 1 }, (_, i) => split(side, i / pieces)[1][0]);
}

function toward(points: Point[]): Point {
  const [from, ...rest] = points;
  const next = rest.find((at) => Math.hypot(at.x - from!.x, at.y - from!.y) > 1e-6);
  if (!next) return { x: 0, y: 0 };
  const length = Math.hypot(next.x - from!.x, next.y - from!.y);
  return { x: (next.x - from!.x) / length, y: (next.y - from!.y) / length };
}

const known = new WeakMap<PathShape, Line[]>();

function linesOf(shape: PathShape): Line[] {
  const found = known.get(shape);
  if (found) return found;
  const lines = sidesOf(shape).map((side) => {
    const points = flattened(side);
    const back = toward([...side].reverse());
    const along = points.slice(1).map((to, i) => toward([points[i]!, to]));
    return { points, ways: [toward(side), ...along, { x: -back.x, y: -back.y }] };
  });
  known.set(shape, lines);
  return lines;
}

export function besides(at: Point, from: Point, to: Point): { along: number; distance: number } {
  const [side, away] = [minus(to, from), minus(at, from)];
  const along = dot(away, side) / dot(side, side);
  const nearest = Math.min(1, Math.max(0, along || 0));
  return { along, distance: Math.hypot(away.x - side.x * nearest, away.y - side.y * nearest) };
}

export function nearestOn(shape: PathShape, at: Point): { side: number; t: number; distance: number } {
  let nearest = { side: 0, t: 0, distance: Infinity };
  for (const [side, { points }] of linesOf(shape).entries()) {
    for (let i = 1; i < points.length; i++) {
      const { along, distance } = besides(at, points[i - 1]!, points[i]!);
      if (distance < nearest.distance) nearest = { side, t: (i - 1 + Math.min(1, Math.max(0, along || 0))) / (points.length - 1), distance };
    }
  }
  return nearest;
}

export function encircles(shape: PathShape | PathShape[], at: Point): boolean {
  let turns = 0;
  const pass = (from: Point, to: Point) => {
    if (from.y <= at.y === to.y <= at.y) return;
    const left = cross(minus(to, from), minus(at, from));
    if (left > 0 === to.y > from.y) turns += to.y > from.y ? 1 : -1;
  };
  for (const lines of partsOf(shape).map(linesOf)) {
    for (const { points } of lines) for (let i = 1; i < points.length; i++) pass(points[i - 1]!, points[i]!);
    pass(lines.at(-1)!.points.at(-1)!, lines[0]!.points[0]!);
  }
  return turns !== 0;
}

export function inkedAt(shape: PathShape, at: Point, by: number, miterLimit: number): boolean {
  const lines = linesOf(shape).filter(({ ways: [start] }) => start!.x !== 0 || start!.y !== 0);
  const onSide = lines.some(({ points, ways }) =>
    points.some((from, i) => {
      const [away, before, after] = [minus(at, from), ways[i]!, ways[i + 1]!];
      const ahead = dot(away, after);
      if (ahead <= 0) return dot(away, before) >= 0 && Math.hypot(away.x, away.y) <= by;
      return Math.abs(cross(after, away)) <= by && i < points.length - 1 && dot(minus(at, points[i + 1]!), after) <= 0;
    }),
  );
  return onSide || lines.some(({ points, ways }, i) => {
    const before = i > 0 || shape.closed ? lines.at(i - 1)! : undefined;
    return !!before && onCorner(minus(at, points[0]!), before.ways.at(-1)!, ways[0]!, by, miterLimit);
  });
}

function onCorner(away: Point, before: Point, after: Point, by: number, miterLimit: number): boolean {
  if (dot(away, before) < 0 || dot(away, after) > 0) return false;
  const bend = 1 + dot(before, after);
  if ((bend / 2) * miterLimit ** 2 >= 1) return Math.abs(cross(before, away)) <= by && Math.abs(cross(after, away)) <= by;
  const outward = Math.sign(cross(before, after));
  return bend > 1e-9 && outward * (away.x * (before.y + after.y) - away.y * (before.x + after.x)) <= by * bend;
}

export const crosses = (shape: PathShape | PathShape[], range: Rect): boolean =>
  partsOf(shape).flatMap(linesOf).some(({ points }) => points.some((from, i) => i > 0 && passes(range, points[i - 1]!, from)));

function partIn({ x, y, width, height }: Rect, from: Point, to: Point): [number, number] {
  let [enter, leave] = [0, 1];
  for (const [start, by, low, high] of [[from.x, to.x - from.x, x, x + width], [from.y, to.y - from.y, y, y + height]] as const) {
    if (by === 0 && (start <= low || start >= high)) return [1, 0];
    if (by === 0) continue;
    const ends = [(low - start) / by, (high - start) / by];
    enter = Math.max(enter, Math.min(...ends));
    leave = Math.min(leave, Math.max(...ends));
  }
  return [enter, leave];
}

function passes(range: Rect, from: Point, to: Point): boolean {
  const [enter, leave] = partIn(range, from, to);
  return enter < leave;
}

export function isDeepIn(shape: PathShape | PathShape[], range: Rect, depth: number): boolean {
  const rounds = partsOf(shape).map(linesOf).flatMap((lines) => [...lines.map(({ points }) => points), [lines.at(-1)!.points.at(-1)!, lines[0]!.points[0]!]]);
  const rim = rounds.flatMap((points) => points.slice(1).map((to, i) => [points[i]!, to] as const)).filter(([from, to]) => Math.hypot(to.x - from.x, to.y - from.y) > 1e-6);
  const isDeep = (at: Point) => encircles(shape, at) && rim.every(([from, to]) => besides(at, from, to).distance >= depth - 1e-6);
  if (isDeep({ x: range.x + range.width / 2, y: range.y + range.height / 2 })) return true;
  return rim.some(([from, to]) => {
    const { x, y } = toward([from, to]);
    return [depth, -depth].some((by) => {
      const [start, end] = [from, to].map((at) => ({ x: at.x - y * by, y: at.y + x * by })) as [Point, Point];
      const [enter, leave] = partIn(range, start, end);
      return enter <= leave && [enter, (enter + leave) / 2, leave].some((t) => isDeep(between(start, end, t)));
    });
  });
}
