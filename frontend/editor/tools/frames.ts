import type { Color, Contents, Element, Page } from "../../render/document.ts";
import { type Rect, resolve } from "../../render/scene.ts";

export type Tool = "select" | "frame";
type Point = { x: number; y: number };
export type Press = { page: string; tool: Tool; from: Point; to: Point };

export const SIZES = [
  { name: "スマホ", width: 390, height: 844 },
  { name: "Webサイト", width: 1440, height: 900 },
  { name: "正方形", width: 800, height: 800 },
];

export const SMALLEST_DRAG = 4;

export const isEmpty = (page: Page) => !page.children?.length;

export const framesOf = (document: Contents, page: Page): (Element & { id: string })[] =>
  (page.children ?? []).map((id) => ({ id, ...document.elements![id]! })).filter(({ frame, hidden }) => frame && !hidden);

export type Working = { page?: string; selected?: string; chosen?: Tool };

export const workingOn = (now: Working, page?: string): Working => (now.page === page ? now : { page });

export const pressOn = (press: Press | undefined, page?: string) => (press?.page === page ? press : undefined);

export const toolOf = (chosen: Tool | undefined, page?: Page): Tool =>
  chosen ?? (page && isEmpty(page) ? "frame" : "select");

export function fillOf(document: Contents, page: Page, id: string): Color | undefined {
  const [shown] = resolve(document, { ...page, children: [id] });
  return shown?.type === "frame" ? shown.fill : undefined;
}

function frameAt(document: Contents, page: Page, { x, y }: Point): string | undefined {
  return framesOf(document, page)
    .filter((frame) => x >= frame.x && x < frame.x + frame.width && y >= frame.y && y < frame.y + frame.height)
    .at(-1)?.id;
}

export function drawnFrame({ tool, from, to }: Press, zoom: number): Rect | undefined {
  const x = Math.round(Math.min(from.x, to.x));
  const y = Math.round(Math.min(from.y, to.y));
  const width = Math.round(Math.max(from.x, to.x)) - x;
  const height = Math.round(Math.max(from.y, to.y)) - y;
  if (tool !== "frame" || Math.min(width, height) * zoom < SMALLEST_DRAG) return undefined;
  return { x, y, width, height };
}

export const release = (press: Press, to: Point, zoom: number, document: Contents, page: Page): { select: string | undefined } | { place: Rect | undefined } =>
  press.tool === "select" ? { select: frameAt(document, page, press.from) } : { place: drawnFrame({ ...press, to }, zoom) };

export const selectionAfterRefusal = (now: string | undefined, refused: string, before: string | undefined) =>
  now === refused ? before : now;

export function nextName(document: Contents, page: Page): string {
  const names = new Set((page.children ?? []).map((id) => document.elements![id]!.name));
  let number = 1;
  while (names.has(`画面${number}`)) number++;
  return `画面${number}`;
}
