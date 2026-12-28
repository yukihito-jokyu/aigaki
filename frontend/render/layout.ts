import type { Contents, Element } from "./document.ts";
import type { Lettering } from "./fonts.ts";
import { type Engine, type Letters, sizeOf } from "./paragraph.ts";
import { tidy } from "./path.ts";
import { around, lettersOf, originalOf, ownText, partOf, type Rect, spacingOf } from "./scene.ts";

declare const laid: unique symbol;

export type LaidOut = Contents & { readonly [laid]: true; readonly parts?: Map<string, Rect> };

const AXES = {
  x: { size: "width", by: "widthBy", before: "left", after: "right", direction: "horizontal" },
  y: { size: "height", by: "heightBy", before: "top", after: "bottom", direction: "vertical" },
} as const;

type Axis = keyof typeof AXES;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const needsLayout = ({ elements }: Contents) =>
  Object.values(elements ?? {}).some((element) => element?.frame?.layout || Object.keys(element?.instance?.texts ?? {}).length > 0);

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

export async function laidOutWithFonts(engine: Engine, document: Contents): Promise<LaidOut> {
  if (needsLayout(document)) await engine.fonts.prepare([...Object.values(document.elements!), ...partsIn(document).parts.values()].flatMap((element) => element!.text ?? []));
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

let sizes = new Map<string, ReturnType<typeof sizeOf>>();

function partsIn(document: Contents) {
  const parts = new Map<string, Element>();
  const written: string[] = [];
  for (const [id, element] of Object.entries(document.elements!)) {
    const { instance } = element!;
    if (!instance) continue;
    const copy = (from: string): string => {
      const part = document.elements![from]!;
      const own = part.text ? ownText(instance.texts, from, part.text) : undefined;
      if (own !== undefined) written.push(partOf(id, from));
      const text = own === undefined ? part.text : { ...part.text!, text: own };
      parts.set(partOf(id, from), { ...part, text, children: (part.children ?? []).map(copy) });
      return partOf(id, from);
    };
    parts.set(id, { ...element!, children: (document.elements![originalOf(document, instance)]!.children ?? []).map(copy) });
  }
  return { parts, written };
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
    const part = parts.get(id)!;
    if (engine) {
      const { width, height } = measured(engine, lettersOf(document, part.text!, modes.get(id)!), Math.max(1, part.width));
      parts.set(id, { ...part, width: tidy(width), height });
    }
    at(id);
  }
  const boxOf = (id: string): Rect => (wraps(id) ? wholeOf(id) : { ...at(id), x: 0, y: 0 });

  const wholeOf = (id: string): Rect => {
    const { frame, children } = elementOf(id);
    const inside = frame ? [] : shown(children).map((child) => moved(wholeOf(child), at(child)));
    return around(wraps(id) ? inside : [boxOf(id), ...inside])!;
  };

  const settle = (axis: Axis) => {
    const { size, by, before, after, direction } = AXES[axis];
    const fills = (id: string) => elementOf(id)[by] === "fill";
    const layoutOf = (id: string) => {
      const { frame, children } = elementOf(id);
      const spacing = spacingOf(document, frame!.layout!, modes.get(id)!);
      const inside = shown(children);
      const flows = spacing.direction === direction;
      return { flows, inside, gap: spacing.gap, gaps: spacing.gap * Math.max(0, inside.length - 1), before: spacing[before], after: spacing[after] };
    };

    const decided = (id: string): boolean =>
      shown(elementOf(id).children).some((child) => {
        const { text, frame } = elementOf(child);
        return !fills(child) || text || (frame?.layout && decided(child));
      });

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
      if (frame?.layout && element[by]) return fills(id) || decided(id) ? needInside(id) : Math.max(needInside(id), element[size]);
      return fills(id) && !text ? 0 : element[size];
    };
    const needInside = (id: string): number => {
      const { flows, inside, gaps, before, after } = layoutOf(id);
      const widest = Math.max(0, ...inside.filter(fills).map(need));
      const lengths = inside.map((child) => (fills(child) ? widest : need(child)));
      return before + after + (flows ? sum(lengths) + gaps : Math.max(0, ...lengths));
    };

    const place = (id: string) => {
      const { flows, inside, gap, gaps, before, after } = layoutOf(id);
      const room = at(id)[size] - before - after;
      const stretched = inside.filter(fills);
      const rest = room - gaps - sum(inside.filter((child) => !fills(child)).map(need));
      const share = Math.max(0, flows ? rest / stretched.length : room);
      let next = before;
      for (const child of inside) {
        const length = fills(child) ? share : need(child);
        if (!wraps(child)) at(child)[size] = tidy(length);
        at(child)[axis] = tidy(wraps(child) ? next - boxOf(child)[axis] : next);
        if (flows) next += length + gap;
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
    for (const { children } of document.pages ?? []) settleAll(children);
  };
  settle("x");
  settle("y");
  return rects;
}

const moved = (box: Rect, { x, y }: Rect): Rect => ({ ...box, x: x + box.x, y: y + box.y });
