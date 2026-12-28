import type { Contents, Element } from "./document.ts";
import type { Lettering } from "./fonts.ts";
import { type Engine, type Letters, sizeOf } from "./paragraph.ts";
import { tidy } from "./path.ts";
import { around, lettersOf, type Rect, spacingOf } from "./scene.ts";

declare const laid: unique symbol;

export type LaidOut = Contents & { readonly [laid]: true };

const AXES = {
  x: { size: "width", by: "widthBy", before: "left", after: "right", direction: "horizontal" },
  y: { size: "height", by: "heightBy", before: "top", after: "bottom", direction: "vertical" },
} as const;

type Axis = keyof typeof AXES;

const SLACK = 0.01;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const hasLayout = ({ elements }: Contents) => Object.values(elements ?? {}).some((element) => element?.frame?.layout);

export function laidOut(document: Contents, engine?: Engine): LaidOut {
  if (!hasLayout(document)) return document as LaidOut;
  try {
    const rects = rectsIn(document, engine);
    const elements = Object.entries(document.elements!).map(([id, element]) => {
      const rect = rects.get(id);
      return [id, rect && !sameRect(rect, element!) ? { ...element!, ...rect } : element];
    });
    return { ...document, elements: Object.fromEntries(elements) } as LaidOut;
  } catch {
    return document as LaidOut;
  }
}

export async function laidOutWithFonts(engine: Engine, document: Contents): Promise<LaidOut> {
  if (hasLayout(document)) await engine.fonts.prepare(Object.values(document.elements!).flatMap((element) => element!.text ?? []));
  return laidOut(document, engine);
}

export async function withFonts(engine: Engine, texts: Lettering[]): Promise<Engine | undefined> {
  const loaded = await engine.fonts.prepare(texts);
  return loaded === engine.loaded ? undefined : { ...engine, loaded };
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function laidRects({ elements }: Contents, laid: LaidOut): { [id: string]: Rect } {
  const changed = Object.entries(laid.elements ?? {}).filter(([id, element]) => element !== elements![id]);
  return Object.fromEntries(changed.map(([id, element]) => [id, rectOf(element!)]));
}

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height });

type Change = { noLayout?: boolean; staysFrom?: number };

export function foreseen<C extends Change>(laid: LaidOut, changes: { [id: string]: C }, engine?: Engine): { [id: string]: C } {
  const elements = { ...laid.elements };
  const freed = Object.keys(changes).filter((id) => changes[id]!.noLayout && elements[id]?.frame?.layout);
  if (freed.length === 0) return changes;
  for (const id of freed) elements[id] = { ...elements[id]!, widthBy: "", heightBy: "", frame: { ...elements[id]!.frame!, layout: null } };
  const near = (a: Rect, b: Rect) => (["x", "y", "width", "height"] as const).every((side) => Math.abs(a[side] - b[side]) <= SLACK);
  const stays = () => {
    const after = laidOut({ ...laid, elements }, engine).elements!;
    return Object.keys(elements).every((id) => near(after[id]!, elements[id]!));
  };
  const staysFrom = (level: number, inside: string[]): number => {
    if (stays()) return level;
    const around = Object.keys(elements).filter((id) => elements[id]!.frame?.layout && elements[id]!.children?.some((child) => inside.includes(child)));
    for (const { by, direction } of Object.values(AXES))
      for (const id of around.flatMap((id) => (elements[id]!.frame!.layout!.direction === direction ? elements[id]!.children! : [])))
        if (elements[id]![by] === "fill") elements[id] = { ...elements[id]!, [by]: "" };
    return around.length > 0 ? staysFrom(level + 1, around) : 0;
  };
  const from = staysFrom(1, freed);
  return { ...changes, ...Object.fromEntries(freed.map((id) => [id, { ...changes[id]!, staysFrom: from }])) };
}

let sizes = new Map<string, ReturnType<typeof sizeOf>>();

function rectsIn(document: Contents, engine: Engine | undefined): Map<string, Rect> {
  const known = sizes;
  sizes = new Map();
  const measured = (engine: Engine, letters: Letters, width: number) => {
    const key = JSON.stringify([engine.fonts.runsOf(letters), letters.fontSize, letters.lineHeight, letters.autoWidth || width]);
    const size = sizes.get(key) ?? known.get(key) ?? sizeOf(engine, letters, width);
    sizes.set(key, size);
    return size;
  };
  const elementOf = (id: string): Element => document.elements![id]!;
  const shown = (ids: string[] | null): string[] =>
    (ids ?? []).filter((id) => !elementOf(id).hidden && (!elementOf(id).group || shown(elementOf(id).children).length > 0));

  const modes = new Map<string, string>();
  const inherit = (ids: string[] | null, mode: string) => {
    for (const id of ids ?? []) {
      const { frame, children } = elementOf(id);
      modes.set(id, frame?.mode || mode);
      inherit(children, modes.get(id)!);
    }
  };
  for (const { children, mode } of document.pages ?? []) inherit(children, mode || document.mode);

  const rects = new Map<string, Rect>();
  const at = (id: string): Rect => {
    if (!rects.has(id)) rects.set(id, rectOf(elementOf(id)));
    return rects.get(id)!;
  };
  const boxOf = (id: string): Rect => {
    const { group, instance } = elementOf(id);
    if (group) return wholeOf(id);
    if (!instance) return { ...at(id), x: 0, y: 0 };
    const choice = instance.choice ?? [];
    const { root } = document.components![instance.component]!.find((variant) => choice.every((option, axis) => option === variant.choice![axis]))!;
    return { ...rectOf(elementOf(root)), x: 0, y: 0 };
  };

  const wholeOf = (id: string): Rect => {
    const { group, frame, children } = elementOf(id);
    const inside = frame ? [] : shown(children).map((child) => moved(wholeOf(child), at(child)));
    return around(group ? inside : [boxOf(id), ...inside])!;
  };

  const lines = new Map<string, string[][]>();
  let inColumns: boolean;

  const settle = (axis: Axis, screen: string) => {
    const { size, by, before, after, direction } = AXES[axis];
    const fills = (id: string) => elementOf(id)[by] === "fill";
    const layoutOf = (id: string) => {
      const { frame, children, [by]: sizing } = elementOf(id);
      const spacing = spacingOf(document, frame!.layout!, modes.get(id)!);
      const inside = shown(children);
      const flows = spacing.direction === direction;
      const wraps = spacing.wrap && flows && sizing !== "hug";
      const gapsOf = (items: unknown[]) => spacing.gap * Math.max(0, items.length - 1);
      return { flows, wraps, inside, gap: spacing.gap, gapsOf, before: spacing[before], after: spacing[after] };
    };

    const decides = (id: string) => {
      const { text, frame } = elementOf(id);
      return !fills(id) || text || (frame?.layout && decided(id));
    };
    const decided = (id: string): boolean => shown(elementOf(id).children).some(decides);

    const needs = new Map<string, number>();
    const need = (id: string): number => {
      if (!needs.has(id)) needs.set(id, needOf(id));
      return needs.get(id)!;
    };
    const needOf = (id: string): number => {
      const element = elementOf(id);
      const { frame, text, group, instance, children, widthBy } = element;
      if (group) settleAll(children);
      if (group || instance) return boxOf(id)[size];
      if (text && widthBy === "fill" && engine) {
        const letters = lettersOf(document, text, modes.get(id)!);
        return axis === "x" ? measured(engine, { ...letters, autoWidth: true }, 0).width : measured(engine, letters, Math.max(1, at(id).width)).height;
      }
      if (frame?.layout && element[by]) return fills(id) || decided(id) ? needInside(id) : Math.max(needInside(id), element[size]);
      return fills(id) && !text ? 0 : element[size];
    };
    const most = (ids: string[]) => Math.max(0, ...ids.map(need));
    const heldBy = (ids: string[]) => ids.filter((id) => !fills(id));
    const thicknessOf = (rows: string[][]): number[] => {
      const known = (row: string[]) => row.some((id) => decides(id) && need(id));
      const [thinnest = 0] = rows.filter(known).map(most).sort((a, b) => a - b);
      return rows.map((row) => (known(row) || !row.some(fills) ? most(row) : Math.max(most(row), thinnest)));
    };
    const needInside = (id: string): number => {
      const { flows, inside, gapsOf, before, after } = layoutOf(id);
      const rows = lines.get(id) ?? [inside];
      const widest = most(inside.filter(fills));
      const lengths = inside.map((child) => (fills(child) ? widest : need(child)));
      return before + after + (flows ? sum(lengths) + gapsOf(inside) : sum(thicknessOf(rows)) + gapsOf(rows));
    };

    const wrapped = (inside: string[], room: number, gap: number): string[][] => {
      const rows: string[][] = [];
      let used = Infinity;
      for (const child of inside) {
        const length = fills(child) ? Math.max(1, need(child)) : need(child);
        used += gap + length;
        if (used > room + SLACK) {
          rows.push([]);
          used = length;
        }
        rows.at(-1)!.push(child);
      }
      return rows;
    };

    const leveled = (rows: string[][], room: number): number[] => {
      if (rows.length < 2) return [room];
      const needed = thicknessOf(rows);
      const short = room < sum(needed);
      const least = rows.map((row, at) => (short ? most(heldBy(row)) : needed[at]!));
      const largest = rows.map((row, at) => (short || !row.some(fills) ? needed[at]! : Infinity));
      const thickAt = (level: number) => least.map((thick, at) => Math.max(thick, Math.min(largest[at]!, level)));
      let [low, high] = [0, room];
      for (let step = 0; step < 50; step++) {
        const level = (low + high) / 2;
        if (sum(thickAt(level)) > room) high = level;
        else low = level;
      }
      return thickAt(low);
    };

    const place = (id: string) => {
      const { flows, wraps, inside, gap, gapsOf, before, after } = layoutOf(id);
      const room = at(id)[size] - before - after;
      if (wraps && !(axis === "y" && lines.has(id))) {
        lines.set(id, wrapped(inside, room, gap));
        inColumns ||= axis === "y" && lines.get(id)!.length > 1;
      }
      const rows = lines.get(id) ?? [inside];
      const thick = flows ? [] : leveled(rows, room - gapsOf(rows));
      let start = before;
      for (const [index, row] of rows.entries()) {
        const rest = room - gapsOf(row) - sum(heldBy(row).map(need));
        const share = Math.max(0, flows ? rest / row.filter(fills).length : thick[index]!);
        let next = start;
        for (const child of row) {
          const { group, instance } = elementOf(child);
          const length = fills(child) ? share : need(child);
          if (!group && !instance) at(child)[size] = tidy(length);
          at(child)[axis] = tidy(group ? next - boxOf(child)[axis] : next);
          if (flows) next += length + gap;
        }
        if (!flows) start += thick[index]! + gap;
      }
    };
    const settleAll = (ids: string[] | null) => {
      for (const id of shown(ids)) {
        const { frame, children, [by]: sizing } = elementOf(id);
        if (frame?.layout) {
          if (sizing === "hug") at(id)[size] = tidy(need(id));
          place(id);
        }
        settleAll(children);
      }
    };
    settleAll([screen]);
  };
  for (const screen of (document.pages ?? []).flatMap(({ children }) => children ?? [])) {
    inColumns = false;
    settle("x", screen);
    settle("y", screen);
    if (inColumns) {
      settle("x", screen);
      settle("y", screen);
    }
  }
  return rects;
}

const moved = (box: Rect, { x, y }: Rect): Rect => ({ ...box, x: x + box.x, y: y + box.y });
