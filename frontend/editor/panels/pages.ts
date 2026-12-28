import type { Page } from "../../render/document.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";

const existing = (pages: Page[], opened: string[]) => opened.find((id) => pages.some((page) => page.id === id));

export const withoutOriginals = (pages: Page[]) => pages.filter(({ component }) => component === undefined);

export const openPage = (opened: string[], id: string) => [id, ...opened.filter((other) => other !== id)];

export const openChanged = (opened: string[], changed: string[]) => {
  const next = opened.find((id) => changed.includes(id)) ?? changed[0];
  return next === undefined ? opened : openPage(opened, next);
};

export function withShownPage(opened: string[], pages: Page[]) {
  if (pages.length === 0) return opened;
  const shown = existing(pages, opened);
  if (!shown) return [...opened, pages[0]!.id];
  const left = new Set(pages.flatMap(({ id, component }) => (component === undefined || id === shown ? [] : [id])));
  return opened.some((id) => left.has(id)) ? opened.filter((id) => !left.has(id)) : opened;
}

export const shownPage = (opened: string[], pages: Page[]) => pages.find(({ id }) => id === existing(pages, opened));

export const allowed = (pages: Page[], id: string) => {
  const at = pages.findIndex((page) => page.id === id);
  return { up: at > 0, down: at < pages.length - 1, remove: pages.length > 1 };
};

export type Span = { top: number; bottom: number };
type Drop = { by: number; line: number };
export type PageDrag = { id: string; order: string[]; from: number; moved: boolean; drop?: Drop };

export const pressPage = (pages: Page[], id: string, y: number): PageDrag => ({ id, order: pages.map((page) => page.id), from: y, moved: false });

export const dragOn = (drag: PageDrag | undefined, pages: Page[], covered: boolean) =>
  !covered && drag?.order.length === pages.length && drag.order.every((id, at) => id === pages[at]!.id) ? drag : undefined;

export const dragHeld = (drag: PageDrag | undefined, buttons: number) => (buttons & 1 ? drag : undefined);

export const clickOpens = (detail: number, dragged: boolean) => detail === 0 || !dragged;

function dropAt(rows: Span[], from: number, y: number): Drop | undefined {
  const above = rows.filter(({ top, bottom }) => y >= (top + bottom) / 2).length;
  const by = above > from ? above - from - 1 : above - from;
  return by === 0 ? undefined : { by, line: above === 0 ? rows[0]!.top : rows[above - 1]!.bottom };
}

export function dragTo(drag: PageDrag, rows: Span[], y: number, listTop: number): PageDrag {
  const moved = drag.moved || Math.abs(y - drag.from) >= SMALLEST_DRAG;
  return { ...drag, moved, drop: moved ? dropAt(rows, drag.order.indexOf(drag.id), y - listTop) : undefined };
}
