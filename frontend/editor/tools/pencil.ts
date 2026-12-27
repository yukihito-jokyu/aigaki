import type { Page, Point, Vertex } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { besides, dot, minus, placed, type Side, sidesOf, split } from "../../render/path.ts";
import { toDocument, type View } from "../canvas/view.ts";
import { SMALLEST_DRAG } from "./frames.ts";
import { beyond, distance, newPath, type Pen, penPressAt, smoothed, type Step, stepOf, stepped, type Target } from "./pen.ts";
import type { Piece } from "./selection.ts";

export type Stroke = { points: Point[]; cursor: Point; page: string; pen: Pen };

type Curve = Extract<Side, { length: 4 }>;

const TOLERANCE = 1.5;
const REACH = 2;
const SHARP = Math.cos(Math.PI / 3);
const REFITS = 4;
const MOST_SPOTS = 12;
const SAME = 0.5;
const ROUNDED = Math.SQRT1_2;

export const begun = (pieces: Piece[], at: Point, id: string): Step => stepOf(undefined, {}, penPressAt(undefined, pieces, at, 1, id), 1);

export function traced(stroke: Stroke, cursor: Point, view: View): Stroke {
  const [at, last] = [toDocument(view, cursor), stroke.points.at(-1)];
  return { ...stroke, cursor, points: last && distance(last, at) * view.zoom < SAME ? stroke.points : [...stroke.points, at] };
}

export const drawnTo = (stroke: Stroke, cursor: Point, view: View, pressing: boolean) => (pressing ? traced(stroke, cursor, view) : undefined);

export function strokeOf(target: Target | undefined, { points, pen }: Stroke, zoom: number, shape: (points: Point[], zoom: number) => Vertex[]): Step {
  const { drawing } = pen;
  if (!target || !drawing || !points.some((at) => distance(points[0]!, at) * zoom >= SMALLEST_DRAG)) return { pen: {}, selected: [] };
  return { pen: {}, create: newPath(drawing, placed({ points: shape(points, zoom), closed: false }, (at) => minus(at, target.origin))) };
}

export const whileDrawing = (document: LaidOut, page: Page, step: Step) => stepped(document, page, undefined, step) as LaidOut;

function toward(from: Point, to: Point): Point {
  const length = distance(from, to) || 1;
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

const isGentle = (points: Point[], i: number) => i > 0 && i < points.length - 1 && dot(toward(points[i - 1]!, points[i]!), toward(points[i]!, points[i + 1]!)) >= SHARP;

function steadied(points: Point[], most: number): Point[] {
  return points.map((at, i) => {
    if (!isGentle(points, i)) return at;
    const [before, after] = [points[i - 1]!, points[i + 1]!];
    const middle = { x: (before.x + at.x * 2 + after.x) / 4, y: (before.y + at.y * 2 + after.y) / 4 };
    return beyond(at, toward(at, middle), Math.min(most, distance(at, middle)));
  });
}

export function throughAll(points: Point[], zoom: number): Vertex[] {
  const corners = steadied(points, ROUNDED / zoom).map((at) => ({ ...at, smooth: false }));
  return corners.map((at, i) => (isGentle(corners, i) ? smoothed({ points: corners, closed: false }, i) : at));
}

export function simplified(points: Point[], zoom: number): Vertex[] {
  const [reach, tolerance] = [REACH / zoom, TOLERANCE / zoom];
  const spots = [...sidesOf({ points: throughAll(points, zoom), closed: false }).flatMap((side) => spotsOn(side, reach)), points.at(-1)!];
  const cuts = [...cornersIn(spots, reach), spots.length - 1];
  return cuts.map((to, i) => fitted(spots.slice(cuts[i - 1] ?? 0, to + 1), reach, tolerance)).reduce((drawn, next) => joined(drawn, next, false));
}

function spotsOn(side: Side, apart: number): Point[] {
  const count = Math.min(MOST_SPOTS, Math.ceil(distance(side[0], side.at(-1)!) / apart));
  return Array.from({ length: count }, (_, i) => split(side, i / count)[1][0]);
}

function spotAway(points: Point[], index: number, step: 1 | -1, reach: number): Point {
  let i = index;
  while (points[i + step] && distance(points[i]!, points[index]!) < reach) i += step;
  return points[i]!;
}

function endWay(points: Point[], index: number, step: 1 | -1, reach: number): Point {
  const at = points[index]!;
  const inverted = (spot: Point) => {
    const way = minus(spot, at);
    const square = dot(way, way) || 1;
    return { x: way.x / square, y: way.y / square };
  };
  const [near, far] = [spotAway(points, index, step, reach), spotAway(points, index, step, reach * 2)];
  return near === far ? toward(at, near) : toward(inverted(far), inverted(near));
}

function cornersIn(points: Point[], reach: number): number[] {
  const bends = points.map((at, i) => {
    const [before, after] = [spotAway(points, i, -1, reach), spotAway(points, i, 1, reach)];
    return distance(before, at) < reach || distance(at, after) < reach ? 1 : dot(toward(before, at), toward(at, after));
  });
  const corners: number[] = [];
  for (const [i, bend] of bends.entries()) {
    if (bend >= SHARP) continue;
    const last = corners.at(-1);
    if (last === undefined || distance(points[last]!, points[i]!) >= reach * 2) corners.push(i);
    else if (bend < bends[last]!) corners[corners.length - 1] = i;
  }
  return corners;
}

const joined = (drawn: Vertex[], next: Vertex[], smooth: boolean): Vertex[] => [...drawn.slice(0, -1), { ...next[0]!, before: drawn.at(-1)!.before, smooth }, ...next.slice(1)];

function fitted(points: Point[], reach: number, tolerance: number): Vertex[] {
  const [from, to] = [points[0]!, points.at(-1)!];
  if (points.every((at) => besides(at, from, to).distance <= tolerance)) return [{ ...from, smooth: false }, { ...to, smooth: false }];
  const curved = (part: Point[], start: Point, end: Point): Vertex[] => {
    const { curve, worst, away } = nearestCurve(part, start, end, tolerance);
    if (away <= tolerance) return [{ ...curve[0], after: curve[1], smooth: false }, { ...curve[3], before: curve[2], smooth: false }];
    const way = toward(spotAway(part, worst, -1, reach), spotAway(part, worst, 1, reach));
    return joined(curved(part.slice(0, worst + 1), start, { x: -way.x, y: -way.y }), curved(part.slice(worst), way, end), true);
  };
  return curved(points, endWay(points, 0, 1, reach * 1.5), endWay(points, points.length - 1, -1, reach * 1.5));
}

function nearestCurve(points: Point[], start: Point, end: Point, tolerance: number) {
  const lengths = points.map(() => 0);
  for (let i = 1; i < points.length; i++) lengths[i] = lengths[i - 1]! + distance(points[i - 1]!, points[i]!);
  let times = lengths.map((length) => length / lengths.at(-1)!);
  for (let refit = 0; ; refit++) {
    const curve = curveAt(points, times, start, end);
    const { worst, away } = farthest(points, times, curve);
    if (away <= tolerance || away > tolerance * 4 || refit === REFITS) return { curve, worst, away };
    times = times.map((t, i) => {
      const [[, , before, at], [, after]] = split(curve, t) as [Curve, Curve];
      const way = minus(after, before);
      return Math.min(1, Math.max(0, t + (dot(minus(points[i]!, at), way) / dot(way, way) / 3 || 0)));
    });
  }
}

function farthest(points: Point[], times: number[], curve: Curve) {
  let [worst, away] = [0, 0];
  for (let i = 1; i < points.length - 1; i++) {
    const apart = distance(points[i]!, split(curve, times[i]!)[1][0]);
    if (apart > away) [worst, away] = [i, apart];
  }
  return { worst, away };
}

function curveAt(points: Point[], times: number[], start: Point, end: Point): Curve {
  const [from, to] = [points[0]!, points.at(-1)!];
  let [a, b, c, p, q] = [0, 0, 0, 0, 0];
  for (const [i, at] of points.entries()) {
    const [t, s] = [times[i]!, 1 - times[i]!];
    const [near, far] = [3 * s * s * t, 3 * s * t * t];
    const rest = minus(at, beyond({ x: from.x * (s ** 3 + near), y: from.y * (s ** 3 + near) }, to, far + t ** 3));
    a += near * near;
    b += near * far * dot(start, end);
    c += far * far;
    p += near * dot(start, rest);
    q += far * dot(end, rest);
  }
  const [chord, whole] = [distance(from, to), a * c - b * b];
  const [after, before] = [(p * c - q * b) / whole, (a * q - b * p) / whole];
  const isLoose = !(after > 0 && before > 0) || after + before > chord * 3;
  return [from, beyond(from, start, isLoose ? chord / 3 : after), beyond(to, end, isLoose ? chord / 3 : before), to];
}
