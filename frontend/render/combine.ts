import type Paper from "paper";
import core from "paper/dist/paper-core.js";
import type { Point, Vertex } from "./document.ts";
import { extentOf, type PathShape, placed, tidy } from "./path.ts";
import type { Node, Rect } from "./scene.ts";

export type Combining = "unite" | "subtract" | "intersect" | "exclude";

const paper = core as unknown as typeof Paper;

// 円の 4 分の 1 を 1 本の曲線で描くときの、半径に対する制御点の長さ。
const ROUND = (4 / 3) * (Math.SQRT2 - 1);

const vertex = (x: number, y: number, before?: [number, number], after?: [number, number]): Vertex => ({
  x,
  y,
  ...(before && { before: { x: before[0], y: before[1] } }),
  ...(after && { after: { x: after[0], y: after[1] } }),
  smooth: false,
});

function rounded({ x, y, width, height }: Rect, radius: number): Vertex[] {
  const r = Math.min(radius, width / 2, height / 2);
  const [right, bottom] = [x + width, y + height];
  if (r <= 0) return [vertex(x, y), vertex(right, y), vertex(right, bottom), vertex(x, bottom)];
  const k = r * (1 - ROUND);
  return [
    vertex(x + r, y, [x + k, y]),
    vertex(right - r, y, undefined, [right - k, y]),
    vertex(right, y + r, [right, y + k]),
    vertex(right, bottom - r, undefined, [right, bottom - k]),
    vertex(right - r, bottom, [right - k, bottom]),
    vertex(x + r, bottom, undefined, [x + k, bottom]),
    vertex(x, bottom - r, [x, bottom - k]),
    vertex(x, y + r, undefined, [x, y + k]),
  ];
}

function oval({ x, y, width, height }: Rect): Vertex[] {
  const [across, down] = [width / 2, height / 2];
  const [middle, center] = [x + across, y + down];
  const [kx, ky] = [across * ROUND, down * ROUND];
  return [
    vertex(middle, y, [middle - kx, y], [middle + kx, y]),
    vertex(x + width, center, [x + width, center - ky], [x + width, center + ky]),
    vertex(middle, y + height, [middle + kx, y + height], [middle - kx, y + height]),
    vertex(x, center, [x, center + ky], [x, center - ky]),
  ];
}

export function contoursOf(node: Node): PathShape[] {
  if (node.type === "combined") return node.contours;
  if (node.type === "path") return [node];
  if (node.type === "polygon") return [{ points: node.corners.map(({ x, y }) => vertex(x, y)), closed: true }];
  return [{ points: node.type === "ellipse" ? oval(node) : rounded(node, node.type === "rectangle" ? node.radius : 0), closed: true }];
}

function solid(contours: PathShape[]): paper.CompoundPath {
  const children = contours.map(({ points }) => {
    const segments = points.map((at) => {
      const reach = (to?: Point | null) => (to ? new paper.Point(to.x - at.x, to.y - at.y) : undefined);
      return new paper.Segment(new paper.Point(at.x, at.y), reach(at.before), reach(at.after));
    });
    return new paper.Path({ segments, closed: true, insert: false });
  });
  return new paper.CompoundPath({ children, fillRule: "nonzero", insert: false });
}

function verticesOf(path: paper.Path): Vertex[] {
  if (path.segments.length === 1) path.divideAt(path.length / 2);
  return path.segments.map(({ point, handleIn, handleOut }) => {
    const reach = ({ x, y }: paper.Point): [number, number] => [point.x + x, point.y + y];
    return vertex(point.x, point.y, handleIn.isZero() ? undefined : reach(handleIn), handleOut.isZero() ? undefined : reach(handleOut));
  });
}

export function combined(how: Combining, back: Node, front: Node): { box: Rect; outline: Vertex[][] } | undefined {
  if (!paper.project) {
    new paper.Project(new paper.Size(1, 1));
    paper.view.remove();
  }
  const result = solid(contoursOf(back))[how](solid(contoursOf(front)), { insert: false });
  const paths = (result.children ?? [result]) as paper.Path[];
  const contours = paths.map((path): PathShape => ({ points: verticesOf(path), closed: true })).filter(({ points }) => points.length > 1);
  const box = extentOf(contours);
  if (!(box.width > 0 && box.height > 0)) return undefined;
  return { box, outline: contours.map((contour) => placed(contour, ({ x, y }) => ({ x: tidy(x - box.x), y: tidy(y - box.y) })).points) };
}
