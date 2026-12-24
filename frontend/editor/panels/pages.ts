import type { Page } from "../../render/document.ts";

const existing = (pages: Page[], opened: string[]) => opened.find((id) => pages.some((page) => page.id === id));

export const openPage = (opened: string[], id: string) => [id, ...opened.filter((other) => other !== id)];

export const withShownPage = (opened: string[], pages: Page[]) =>
  pages.length === 0 || existing(pages, opened) ? opened : [...opened, pages[0]!.id];

export const shownPage = (opened: string[], pages: Page[]) => pages.find(({ id }) => id === existing(pages, opened));
