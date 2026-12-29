import type { Contents, Element, Page } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import type { Point } from "./selection.ts";
import type { Pen } from "./pen.ts";
import type { Shape } from "./shapes.ts";
import type { Stuck } from "./unmovable.ts";

export type Tool = "select" | "frame" | "pen" | "pencil" | "text" | Shape;

export const SIZES = [
  { name: "スマホ", width: 390, height: 844 },
  { name: "Webサイト", width: 1440, height: 900 },
  { name: "正方形", width: 800, height: 800 },
];

export const SMALLEST_DRAG = 4;

export const isEmpty = ({ component, children }: Page) => component === undefined && !children?.length;

export const framesOf = (document: Contents, page: Page): (Element & { id: string })[] =>
  (page.component === undefined ? (page.children ?? []) : []).map((id) => ({ id, ...document.elements![id]! })).filter(({ frame, hidden }) => frame && !hidden);

export type Working = { page?: string; selected: string[]; chosen?: Tool; pen?: Pen; stuck?: Stuck };

export const workingOn = (now: Working, page?: string): Working => (now.page === page ? now : { page, selected: [] });

export const withTool = ({ stuck: _, ...now }: Working, chosen?: Tool): Working => ({ ...now, chosen, pen: chosen === now.chosen ? now.pen : undefined });
export const placedOn = (now: Working, { page }: { page: string }, placed: string[]): Working => (now.page === page ? { page, selected: placed } : now);

export const pressOn = <P extends { page: string }>(press: P | undefined, page?: string) => (press?.page === page ? press : undefined);

export const pageOf = (document: Contents, id?: string) => document.pages?.find((page) => page.id === id);

export const toolOf = (chosen: Tool | undefined, page?: Page): Tool =>
  chosen ?? (page && isEmpty(page) ? "frame" : "select");

export function drawnFrame({ from, to }: { from: Point; to: Point }, zoom: number, side = Math.min): Rect | undefined {
  const x = Math.round(Math.min(from.x, to.x));
  const y = Math.round(Math.min(from.y, to.y));
  const width = Math.round(Math.max(from.x, to.x)) - x;
  const height = Math.round(Math.max(from.y, to.y)) - y;
  if (side(width, height) * zoom < SMALLEST_DRAG) return undefined;
  return { x, y, width, height };
}

export function fallbacks() {
  const known = new WeakMap<string[], string[]>();
  return (refused: string[], before: string[]) => {
    const back = known.get(before) ?? before;
    known.set(refused, back);
    return (now: string[]) => (now === refused ? back : now);
  };
}

export function nextName(document: Contents, page: Pick<Page, "children">): string {
  return numbered("画面", (page.children ?? []).map((id) => document.elements![id]!.name));
}

export function numbered(base: string, names: string[]): string {
  const used = new Set(names);
  let number = 1;
  while (used.has(`${base}${number}`)) number++;
  return `${base}${number}`;
}
