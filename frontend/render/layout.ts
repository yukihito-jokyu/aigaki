import type { Contents, Element } from "./document.ts";
import type { Lettering } from "./fonts.ts";
import { type Engine, fits, type Letters, sizeOf } from "./paragraph.ts";
import { tidy } from "./path.ts";
import { around, lettersOf, originalOf, ownText, partOf, type Rect, spacingOf } from "./scene.ts";

declare const laid: unique symbol;

export type LaidOut = Contents & { readonly [laid]: true; readonly parts?: Map<string, Rect> };

const AXES = {
  x: { size: "width", by: "widthBy", before: "left", after: "right", direction: "horizontal" },
  y: { size: "height", by: "heightBy", before: "top", after: "bottom", direction: "vertical" },
} as const;

type Axis = keyof typeof AXES;

const SLACK = 0.01;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const chunked = <T>(items: T[], count: number): T[][] => Array.from({ length: Math.ceil(items.length / count) }, (_, at) => items.slice(at * count, (at + 1) * count));

const sizedByVariable = ({ text, widthBy }: Element) => widthBy !== "fill" && (text?.fontSize.variable ?? text?.lineHeight?.variable) != null;

export const needsLayout = ({ elements }: Contents) =>
  Object.values(elements ?? {}).some((element) => element?.frame?.layout || Object.keys(element?.instance?.texts ?? {}).length > 0 || sizedByVariable(element!));

export function laidOut(document: Contents, engine?: Engine): LaidOut {
  if (!needsLayout(document)) return document as LaidOut;
  try {
    const rects = rectsIn(document, engine);
    const elements = Object.entries(document.elements!).map(([id, element]) => {
      const rect = rects.get(id);
      return [id, rect && !sameRect(rect, element!) ? { ...element!, ...rect } : element];
    });
    const parts = new Map([...rects].filter(([id]) => !document.elements![id]));
    return { ...document, elements: Object.fromEntries(elements), parts } as LaidOut;
  } catch {
    return document as LaidOut;
  }
}

export async function laidOutWithFonts(engine: Engine, document: Contents, reads = needsLayout(document)): Promise<LaidOut> {
  if (reads) await engine.fonts.prepare([...Object.values(document.elements!), ...partsIn(document).parts.values()].flatMap((element) => element!.text ?? []));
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

export const partRects = ({ elements, parts }: LaidOut): { [id: string]: Rect } =>
  Object.fromEntries([...(parts ?? [])].filter(([id, rect]) => !sameRect(rect, elements![id.slice(id.indexOf("/") + 1)]!)));

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height });

type Change = { noLayout?: boolean; staysFrom?: number };

export function foreseen<C extends Change>(laid: LaidOut, changes: { [id: string]: C }, engine?: Engine): { [id: string]: C } {
  const freed = Object.keys(changes).filter((id) => changes[id]!.noLayout && laid.elements?.[id]?.frame?.layout);
  if (freed.length === 0) return changes;
  const from = staysFrom(laid, freed, engine);
  return { ...changes, ...Object.fromEntries(freed.map((id) => [id, { ...changes[id]!, staysFrom: from }])) };
}

export function staysFrom(laid: LaidOut, freed: string[], engine?: Engine): number {
  const elements = { ...laid.elements };
  for (const id of freed) if (elements[id]) elements[id] = { ...elements[id], widthBy: "", heightBy: "", frame: elements[id].frame && { ...elements[id].frame, layout: null } };
  const near = (a: Rect, b: Rect) => (["x", "y", "width", "height"] as const).every((side) => Math.abs(a[side] - b[side]) <= SLACK);
  const stays = () => {
    const after = laidOut({ ...laid, elements }, engine).elements!;
    return Object.keys(elements).every((id) => near(after[id]!, elements[id]!));
  };
  const from = (level: number, inside: string[]): number => {
    if (stays()) return level;
    const around = Object.keys(elements).filter((id) => elements[id]!.frame?.layout && elements[id]!.children?.some((child) => inside.includes(child)));
    for (const { by, direction } of Object.values(AXES))
      for (const id of around.flatMap((id) => (elements[id]!.frame!.layout!.direction === direction ? elements[id]!.children! : [])))
        if (elements[id]![by] === "fill") elements[id] = { ...elements[id]!, [by]: "" };
    return around.length > 0 ? from(level + 1, around) : 0;
  };
  return from(1, freed);
}

let sizes = new Map<string, ReturnType<typeof sizeOf>>();

function partsIn(document: Contents) {
  const parts = new Map<string, Element>();
  const written = Object.keys(document.elements!).filter((id) => sizedByVariable(document.elements![id]!));
  for (const [id, element] of Object.entries(document.elements!)) {
    const { instance } = element!;
    if (!instance) continue;
    const copy = (from: string): string => {
      const part = document.elements![from]!;
      const own = part.text ? ownText(instance.texts, from, part.text) : undefined;
      if (own !== undefined || sizedByVariable(part)) written.push(partOf(id, from));
      const text = own === undefined ? part.text : { ...part.text!, text: own };
      parts.set(partOf(id, from), { ...part, text, children: (part.children ?? []).map(copy) });
      return partOf(id, from);
    };
    parts.set(id, { ...element!, children: (document.elements![originalOf(document, instance)]!.children ?? []).map(copy) });
  }
  return { parts, written };
}

export function opened(document: LaidOut): LaidOut {
  const elements = { ...document.elements };
  for (const [id, part] of partsIn(document).parts) {
    const { instance } = part;
    const group = instance && { instance: null, group: {}, click: part.click ?? document.elements![originalOf(document, instance)]!.click };
    elements[id] = { ...part, ...document.parts?.get(id), ...group };
  }
  return { ...document, elements, parts: undefined };
}

function rectsIn(document: Contents, engine: Engine | undefined): Map<string, Rect> {
  const known = sizes;
  sizes = new Map();
  const measured = (engine: Engine, letters: Letters, width: number) => {
    const key = JSON.stringify([engine.fonts.runsOf(letters), letters.fontSize, letters.lineHeight, letters.autoWidth || width]);
    const size = sizes.get(key) ?? known.get(key) ?? sizeOf(engine, letters, width);
    sizes.set(key, size);
    return size;
  };
  const { parts, written } = partsIn(document);
  const elementOf = (id: string): Element => parts.get(id) ?? document.elements![id]!;
  const wraps = (id: string) => elementOf(id).group || elementOf(id).instance;
  const shown = (ids: string[] | null): string[] =>
    (ids ?? []).filter((id) => !elementOf(id).hidden && (!wraps(id) || shown(elementOf(id).children).length > 0));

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
  for (const id of written) {
    const part = elementOf(id);
    if (engine) {
      const letters = lettersOf(document, part.text!, modes.get(id)!);
      const { width, height } = measured(engine, letters, Math.max(1, part.width));
      if (fits(letters, { height })) parts.set(id, { ...part, width: tidy(width), height });
    }
    at(id);
  }
  const boxOf = (id: string): Rect => (wraps(id) ? wholeOf(id) : { ...at(id), x: 0, y: 0 });

  const wholeOf = (id: string): Rect => {
    const { frame, children } = elementOf(id);
    const inside = frame ? [] : shown(children).map((child) => moved(wholeOf(child), at(child)));
    return around(wraps(id) ? inside : [boxOf(id), ...inside])!;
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
      const grid = spacing.direction === "grid";
      const columns = grid && axis === "x" ? spacing.columns : 0;
      const flows = spacing.direction === direction || columns > 0;
      const folds = spacing.wrap && flows && sizing !== "hug";
      const gap = grid && axis === "y" ? spacing.rowGap : spacing.gap;
      const gapsOf = (items: { length: number }) => gap * Math.max(0, items.length - 1);
      const rowsOf = () => (grid ? chunked(inside, spacing.columns) : (lines.get(id) ?? [inside]));
      return { flows, folds, columns, inside, rowsOf, gap, gapsOf, before: spacing[before], after: spacing[after] };
    };

    const decides = (id: string): boolean => {
      const { text, frame, [by]: sizing } = elementOf(id);
      return !!text || (!fills(id) && need(id) > 0) || (!!(wraps(id) || (frame?.layout && sizing)) && decided(id));
    };
    const decided = (id: string): boolean => shown(elementOf(id).children).some(decides);

    const needs = new Map<string, number>();
    const need = (id: string): number => {
      if (!needs.has(id)) needs.set(id, needOf(id));
      return needs.get(id)!;
    };
    const needOf = (id: string): number => {
      const element = elementOf(id);
      const { frame, text, children, widthBy } = element;
      if (wraps(id)) {
        settleAll(children);
        return boxOf(id)[size];
      }
      if (text && widthBy === "fill" && engine) {
        const letters = lettersOf(document, text, modes.get(id)!);
        return axis === "x" ? measured(engine, { ...letters, autoWidth: true }, 0).width : measured(engine, letters, Math.max(1, at(id).width)).height;
      }
      if (frame?.layout && element[by]) {
        const inside = needInside(id);
        const onlyLines = inside > 0 && !!children?.length && heldBy(shown(children)).length === children.length;
        return fills(id) || decided(id) || onlyLines ? inside : Math.max(inside, element[size]);
      }
      return fills(id) && !text ? 0 : element[size];
    };
    const most = (ids: string[]) => Math.max(0, ...ids.map(need));
    const heldBy = (ids: string[]) => ids.filter((id) => !fills(id));
    const thicknessOf = (rows: string[][]): number[] => {
      const known = (row: string[]) => row.some((id) => decides(id) && need(id));
      const [thinnest = 0] = rows.filter(known).map(most).sort((a, b) => a - b);
      return rows.map((row) => Math.max(most(row), row.some(fills) ? thinnest : 0));
    };
    const needInside = (id: string): number => {
      const { flows, columns, inside, rowsOf, gapsOf, before, after } = layoutOf(id);
      if (columns) return before + after + columns * Math.max(1, most(inside)) + gapsOf({ length: columns });
      const rows = rowsOf();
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
      const { flows, folds, columns, inside, rowsOf, gap, gapsOf, before, after } = layoutOf(id);
      const room = at(id)[size] - before - after;
      if (folds && !(axis === "y" && lines.has(id))) {
        lines.set(id, wrapped(inside, room, gap));
        inColumns ||= axis === "y" && lines.get(id)!.length > 1;
      }
      const rows = rowsOf();
      const column = columns && Math.max(1, (room - gapsOf({ length: columns })) / columns);
      const thick = flows ? [] : leveled(rows, room - gapsOf(rows));
      let start = before;
      for (const [index, row] of rows.entries()) {
        const rest = room - gapsOf(row) - sum(heldBy(row).map(need));
        const share = column || Math.max(0, flows ? rest / row.filter(fills).length : thick[index]!);
        let next = start;
        for (const child of row) {
          const length = fills(child) ? share : need(child);
          if (!wraps(child)) at(child)[size] = tidy(length);
          at(child)[axis] = tidy(wraps(child) ? next - boxOf(child)[axis] : next);
          if (flows) next += (column || length) + gap;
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
