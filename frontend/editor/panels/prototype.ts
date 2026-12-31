import type { Click, Contents, Page } from "../../render/document.ts";
import { framesOf } from "../tools/frames.ts";
import type { Chosen } from "../tools/selection.ts";
import type { Changes } from "../tools/texts.ts";
import type { Option } from "./choosing.ts";
import { within } from "./components.ts";
import { changeAll } from "./sections.ts";

export const ACTIONS = [
  { value: "move", name: "画面へ移動" },
  { value: "overlay", name: "上に重ねて開く" },
  { value: "close", name: "重ねた画面を閉じる" },
] as const;

export type Action = (typeof ACTIONS)[number]["value"];

export const actionOf = ({ frame, overlay }: Click): Action => (!frame ? "close" : overlay ? "overlay" : "move");

const FIRST = { effect: "fade", seconds: 0.2 };

export const actAll = (chosen: Chosen[], action: Action, first?: string): Changes =>
  changeAll(chosen, ({ click }) => ({ click: { ...FIRST, ...click, frame: action === "close" ? null : (click?.frame ?? first), overlay: action === "overlay" } }));

export const stopAll = (chosen: Chosen[]): Changes => changeAll(chosen, () => ({ noClick: true }));

const reclicked = (chosen: Chosen[], wanted: (click: Click) => unknown, change: Partial<Click>): Changes =>
  Object.fromEntries(chosen.flatMap(({ id, click }) => (click && wanted(click) ? [[id, { click: { ...click, ...change } }]] : [])));

export const goAll = (chosen: Chosen[], frame: string) => reclicked(chosen, (click) => click.frame, { frame });

export const showAll = (chosen: Chosen[], change: Pick<Partial<Click>, "effect" | "seconds">) => reclicked(chosen, () => true, change);

export function screensFor(document: Contents, page: Page, chosen: Chosen[]): { screens: Option[]; first?: string } {
  const others = document.pages!.filter(({ id }) => id !== page.id);
  const row = (on: Page | undefined, id: string) => ({ value: id, name: document.elements![id]!.name, ...(on && on.id !== page.id && { note: on.name }) });
  const held = (screen: string) => {
    const inside = new Set(within(document, [screen]));
    return chosen.filter(({ id }) => inside.has(id)).length;
  };
  const listed = [page, ...others].flatMap((on) => framesOf(document, on).flatMap(({ id }) => (on.id === page.id && held(id) === chosen.length ? [] : [row(on, id)])));
  const now = new Set(chosen.flatMap(({ click }) => click?.frame ?? []));
  const unlisted = [...now].filter((id) => !listed.some(({ value }) => value === id));
  const screens = [...listed, ...unlisted.map((id) => row(pageHolding(document, id), id))];
  return { screens, first: (listed.find(({ value }) => held(value) === 0) ?? screens[0])?.value };
}

const pageHolding = (document: Contents, id: string): Page | undefined => document.pages!.find(({ children }) => within(document, children).includes(id));
