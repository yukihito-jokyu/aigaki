import { around, type Rect } from "../../render/scene.ts";
import { boxesOf, isInSight, outermost, type Piece, tidy, unitsIn } from "./selection.ts";

const LENGTHS = { x: "width", y: "height" } as const;
export type Axis = keyof typeof LENGTHS;

type Stop = { by: number; at: number; center: boolean; box: Rect };
export type Stops = { moving: Rect; x: Stop[]; y: Stop[] };
export type Guide = Rect & { center: boolean };
export type Distance = { dx: number; dy: number };
export type Snapped = Distance & { guides: Guide[] };

export type Arrangement = { axis: Axis; to: "start" | "center" | "end" | "even" };

const SNAP_REACH = 4;

const lasting = (by: number) => (Math.abs(by) < 2e-6 ? 0 : tidy(by));

export const shifted = (at: number, by: number) => (lasting(by) === 0 ? at : tidy(at + by));

const linesOf = (box: Rect, axis: Axis) => {
  const [at, length] = [box[axis], box[LENGTHS[axis]]];
  return [
    { at, center: false },
    { at: at + length, center: false },
    { at: at + length / 2, center: true },
  ];
};

export function stopsOf(pieces: Piece[], ids: string[], into: string[]): Stops | undefined {
  const boxes = boxesOf(pieces);
  const moved = new Set(outermost(pieces, ids));
  const paths = new Map(pieces.map(({ node, within }) => [node.id, [...within, node.id]]));
  const frames = new Set(pieces.filter(({ node }) => node.type === "frame").map(({ node }) => node.id));
  const frameOf = (path: string[]) => path.filter((id) => frames.has(id)).at(-1) ?? "";
  const shared = new Set(into.map((id) => frameOf(paths.get(id) ?? [])));
  const beside = pieces
    .filter(isInSight)
    .filter(({ node, within }) => !paths.get(node.id)!.some((id) => moved.has(id)) && (shared.has(node.id) || shared.has(frameOf(within))));
  const unitOf = unitsIn(pieces, ids);
  const unitInFrame = (piece: Piece) => unitOf({ ...piece, within: piece.within.slice(piece.within.lastIndexOf(frameOf(piece.within)) + 1) });
  const others = [...new Set(beside.map((piece) => (shared.has(piece.node.id) ? piece.node.id : unitInFrame(piece))))].map((id) => boxes.get(id)!);
  const moving = around([...moved].map((id) => boxes.get(id)!));
  if (!moving) return undefined;
  const along = (axis: Axis) => {
    const mine = linesOf(moving, axis);
    return others.flatMap((box) =>
      linesOf(box, axis).flatMap(({ at, center }) =>
        mine.filter((line) => line.center === center).map((line) => ({ by: at - line.at, at, center, box })),
      ),
    );
  };
  return { moving, x: along("x"), y: along("y") };
}

export function snap(stops: Stops, dx: number, dy: number, zoom: number): Snapped {
  const nearest = (axis: Axis, by: number) => {
    let near = { by: Math.round(by), distance: SNAP_REACH / zoom };
    for (const stop of stops[axis]) {
      const distance = Math.abs(stop.by - by);
      if (distance <= near.distance) near = { by: lasting(stop.by), distance };
    }
    return near.by;
  };
  const by = { x: nearest("x", dx), y: nearest("y", dy) };
  const moved = { ...stops.moving, x: stops.moving.x + by.x, y: stops.moving.y + by.y };
  const guides = (["x", "y"] as const).flatMap((axis) => {
    const lines = new Map<number, Guide>();
    for (const { by: distance, at, center, box } of stops[axis]) {
      if (Math.abs(distance - by[axis]) >= 0.001) continue;
      const known = lines.get(tidy(at)) ?? moved;
      lines.set(tidy(at), { ...around([known, box])!, [axis]: at, [LENGTHS[axis]]: 0, center });
    }
    return [...lines.values()];
  });
  return { dx: by.x, dy: by.y, guides };
}

export const labelOf = ({ width, height }: Rect, guides: Guide[]) =>
  guides.some(({ center }) => center) ? "中央に揃いました" : `${width} × ${height}`;

type Box = Rect & { id: string };

const SHARES = { start: 0, center: 0.5, end: 1 };

function spread(boxes: Box[], axis: Axis) {
  const length = LENGTHS[axis];
  const end = (box: Box) => box[axis] + box[length];
  const [first, ...rest] = [...boxes].sort((a, b) => a[axis] - b[axis] || a[length] - b[length]);
  const last = rest.reduce((far, box) => (end(box) > end(far) ? box : far));
  const between = rest.filter((box) => box !== last);
  const gap = (last[axis] - end(first!) - between.reduce((sum, box) => sum + box[length], 0)) / (between.length + 1);
  if (tidy(gap) < 0) return [];
  let next = end(first!) + gap;
  return between.map((box) => {
    const by = next - box[axis];
    next += box[length] + gap;
    return { id: box.id, by };
  });
}

export function distancesOf(pieces: Piece[], selected: string[], { axis, to }: Arrangement): (Distance & { id: string })[] {
  const known = boxesOf(pieces);
  const boxes = outermost(pieces, selected).map((id) => ({ ...known.get(id)!, id }));
  if (boxes.length < 2) return [];
  const whole = around(boxes)!;
  const length = LENGTHS[axis];
  const moves =
    to === "even"
      ? spread(boxes, axis)
      : boxes.map((box) => ({ id: box.id, by: whole[axis] - box[axis] + (whole[length] - box[length]) * SHARES[to] }));
  return moves.filter(({ by }) => lasting(by) !== 0).map(({ id, by }) => ({ id, dx: 0, dy: 0, [`d${axis}`]: by }));
}
