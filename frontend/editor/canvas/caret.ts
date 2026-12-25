import type { Lines, Place } from "../../render/paragraph.ts";

export const ENDING_KEYS = ["Escape"];

type At = { text: string; focus?: number };

export const leansBack = (before: At & { upstream: boolean }, now: At) => (now.focus === before.focus ? before.upstream : now.text !== before.text);

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "isComposing" | "keyCode">;

export const converting = ({ isComposing, keyCode }: Pick<Key, "isComposing" | "keyCode">) => isComposing || keyCode === 229;

export type Move = Place & { goal?: number };

export function moveOf({ key, metaKey, ctrlKey, altKey }: Key, lines: Lines, from: Place, goal: number | undefined, length: number): Move | undefined {
  if (ctrlKey || altKey) return undefined;
  const { x, y, height, line } = lines.caret(from);
  if (metaKey) {
    if (key === "ArrowLeft") return lines.edges(line).start;
    if (key === "ArrowRight") return lines.edges(line).end;
    return undefined;
  }
  const aim = goal ?? x;
  if (key === "ArrowUp") return line === 0 ? { at: 0, upstream: false } : { ...lines.placeAt({ x: aim, y: y - height / 2 }), goal: aim };
  if (key === "ArrowDown") return line === lines.last ? { at: length, upstream: false } : { ...lines.placeAt({ x: aim, y: y + height * 1.5 }), goal: aim };
  return undefined;
}
