import type { Page, Point } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import { type Node, type Rect, resolve } from "../../render/scene.ts";
import { within } from "../panels/components.ts";
import type { Outline } from "./selection.ts";

export type Link = { id: string; from: Rect; to?: Rect; called?: string };

const framesIn = (nodes: Node[]): [string, Rect][] => nodes.flatMap((node) => (node.type === "frame" ? [[node.id, node], ...framesIn(node.children)] : []));

export function linksOf(document: LaidOut, page: Page, outlines: Outline[]): Link[] {
  const linked = outlines.flatMap((from) => {
    const target = document.elements![from.id]!.click?.frame;
    return target ? [{ from, target }] : [];
  });
  if (linked.length === 0) return [];
  const shown = new Map(framesIn(resolve(document, page)));
  const others = linked.every(({ target }) => shown.has(target)) ? [] : document.pages!.filter(({ id }) => id !== page.id);
  const away = new Map(others.flatMap(({ name, children }) => within(document, children).map((id) => [id, name] as const)));
  return linked.map(({ from, target }) => {
    const to = shown.get(target);
    if (to) return { id: from.id, from, to };
    const { name } = document.elements![target]!;
    return { id: from.id, from, called: away.has(target) ? `${name}（${away.get(target)}）` : name };
  });
}

const SHORT = 40;
const TIP = { along: 8, across: 5 };

const middle = ({ y, height }: Rect) => y + height / 2;
const rightOf = ({ x, width }: Rect) => x + width;

type Route = { start: Point; end: Point; line: string; tip: string };

export function routeOf(from: Rect, to: Rect): Route {
  const left = rightOf(to) <= from.x;
  const beside = left || to.x >= rightOf(from);
  const start = { x: left ? from.x : rightOf(from), y: middle(from) };
  const end = { x: beside && !left ? to.x : rightOf(to), y: middle(to) };
  const out = left ? -1 : 1;
  const into = beside ? out : -1;
  const bend = beside ? Math.max(SHORT, Math.abs(end.x - start.x) / 2) : SHORT;
  const around = Math.max(start.x, end.x) + SHORT * 2;
  const [before, after] = beside ? [start.x + out * bend, end.x - into * bend] : [around, around];
  return {
    start,
    end,
    line: `M${start.x} ${start.y}C${before} ${start.y} ${after} ${end.y} ${end.x} ${end.y}`,
    tip: tipAt(end, into),
  };
}

export function stubOf(from: Rect): Route {
  const start = { x: rightOf(from), y: middle(from) };
  const end = { x: start.x + SHORT, y: start.y };
  return { start, end, line: `M${start.x} ${start.y}H${end.x}`, tip: tipAt(end, 1) };
}

const tipAt = ({ x, y }: Point, into: number) => `M${x - into * TIP.along} ${y - TIP.across}L${x} ${y}L${x - into * TIP.along} ${y + TIP.across}`;
