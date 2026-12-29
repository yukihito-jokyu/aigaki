import type { Contents } from "../../render/document.ts";
import { around, type Rect } from "../../render/scene.ts";
import { boxesOf, flows, laidIn, outermost, type Piece, type Point } from "./selection.ts";

type Size = { width: number; height: number };
type Place = { left: number; top: number };
export type Stuck = { ids: string[]; dropped?: Point };

const STAY = 6000;
const GAP = 8;
const MARGIN = 16;
const SIZE_LABEL = 36;
const ZOOM_BAR = 56;

export function draggedInVain(document: Contents, pieces: Piece[], still: string[], grabbed: string): string[] {
  const kept = new Set(still);
  for (const { node } of [...pieces].reverse()) {
    if (node.type !== "group") continue;
    const inside = document.elements![node.id]!.children?.filter((id) => !document.elements![id]!.hidden) ?? [];
    if (inside.length > 0 && inside.every((id) => kept.has(id))) kept.add(node.id);
  }
  const flowing = laidIn(document);
  const held = new Set([...(pieces.find(({ node }) => node.id === grabbed)?.within ?? []), grabbed]);
  const found = outermost(pieces, [...kept].filter((id) => flowing.has(id)));
  return found.sort((a, b) => Number(held.has(b)) - Number(held.has(a)));
}

export function arrangedInVain(document: Contents, pieces: Piece[], selected: string[]): string[] {
  const flowing = laidIn(document);
  return outermost(pieces, selected).filter((id) => flowing.has(id));
}

export type Reason = { frame: string; name: string; box: Rect };

export function reasonFor(document: Contents, pieces: Piece[], stuck: string[]): Reason | undefined {
  const parents = new Map(pieces.map(({ node, within }) => [node.id, within.at(-1)]));
  const frame = stuck.map((id) => parents.get(id)).find((id) => id && flows(document.elements![id]));
  if (!frame) return undefined;
  const boxes = boxesOf(pieces);
  const box = around(stuck.filter((id) => parents.get(id) === frame).map((id) => boxes.get(id)!))!;
  return { frame, name: document.elements![frame]!.name, box };
}

export function labelAt(box: Place & Size, { width, height }: Size, canvas: Size, dropped?: Point): Place {
  const [right, bottom] = [canvas.width - MARGIN - width, canvas.height - ZOOM_BAR - height];
  const left = Math.max(MARGIN, Math.min(box.left + (box.width - width) / 2, right));
  const top = Math.max(MARGIN, Math.min(box.top + (box.height - height) / 2, bottom));
  const places = [
    { left, top: box.top - GAP - height },
    { left, top: box.top + box.height + SIZE_LABEL + GAP },
    { left: box.left + box.width + GAP, top },
    { left: box.left - GAP - width, top },
  ];
  const isUnder = (at: Place) =>
    dropped && Math.abs(dropped.x - at.left - width / 2) <= width / 2 + GAP && Math.abs(dropped.y - at.top - height / 2) <= height / 2 + GAP;
  const over = { left, top: MARGIN };
  const fits = (at: Place) => at.left >= MARGIN && at.left <= right && at.top >= MARGIN && at.top <= bottom;
  return places.find((at) => fits(at) && !isUnder(at)) ?? (isUnder(over) ? { left, top: bottom } : over);
}

export function fading(isHeld: () => boolean, close: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => (isHeld() ? wait() : close()), STAY);
  };
  wait();
  return { wait, stop: () => clearTimeout(timer) };
}
