import type { Color, Contents, Modes, Page, Value } from "./document.ts";
import type { Align, Letters } from "./paragraph.ts";

export type Rect = { x: number; y: number; width: number; height: number };

export type Node = Rect & { id: string; locked: boolean } &
  (
    | { type: "frame"; fill?: Color; children: Node[] }
    | { type: "rectangle"; fill?: Color; radius: number }
    | ({ type: "text"; color: Color } & Letters)
    | { type: "image" }
  );

type Place = { x: number; y: number; mode: string; texts: { [role: string]: string | undefined }; locked: boolean; instance?: string };

export function resolve(document: Contents, page: Page): Node[] {
  const pick = <T>(value: Value<T>, table: { [id: string]: Modes<T> | undefined } | null, mode: string): T => {
    const variable = value.variable == null ? undefined : table![value.variable]!;
    if (!variable) return value.direct!;
    return mode === "dark" ? variable.dark : variable.light;
  };

  const nodes = (ids: string[] | null, place: Place): Node[] =>
    (ids ?? []).flatMap((id) => {
      const element = document.elements![id]!;
      return at(id, { ...place, x: place.x + element.x, y: place.y + element.y });
    });

  const at = (id: string, place: Place): Node[] => {
    const element = document.elements![id]!;
    if (element.hidden) return [];
    const { frame, rectangle, text, image, instance } = element;
    const locked = place.locked || (!place.instance && element.locked);
    const box = { id: place.instance ?? id, locked, x: place.x, y: place.y, width: element.width, height: element.height };
    if (frame) {
      const mode = frame.mode || place.mode;
      const fill = frame.fill ? pick(frame.fill, document.colors, mode) : undefined;
      return [{ ...box, type: "frame", fill, children: nodes(element.children, { ...place, mode, locked }) }];
    }
    if (rectangle) {
      const fill = rectangle.fill ? pick(rectangle.fill, document.colors, place.mode) : undefined;
      const radius = pick(rectangle.cornerRadius, document.numbers, place.mode);
      return [{ ...box, type: "rectangle", fill, radius }, ...nodes(element.children, { ...place, locked })];
    }
    if (text) {
      return [
        {
          ...box,
          type: "text",
          text: Object.hasOwn(place.texts, text.role) ? place.texts[text.role]! : text.text,
          color: pick(text.color, document.colors, place.mode),
          fontSize: pick(text.fontSize, document.numbers, place.mode),
          font: text.font,
          lineHeight: text.lineHeight ? pick(text.lineHeight, document.numbers, place.mode) : undefined,
          align: text.align as Align,
          autoWidth: text.autoWidth,
        },
      ];
    }
    if (image) return [{ ...box, type: "image" }];
    if (instance) {
      const choice = instance.choice ?? [];
      const variant = document.components![instance.component]!.find((variant) =>
        choice.every((option, axis) => option === variant.choice![axis]),
      )!;
      return at(variant.root, { ...place, texts: instance.texts ?? {}, locked, instance: id });
    }
    return nodes(element.children, { ...place, locked });
  };

  return nodes(page.children, { x: 0, y: 0, mode: page.mode || document.mode, texts: {}, locked: false });
}

export const textsIn = (nodes: Node[]): (Node & { type: "text" })[] =>
  nodes.flatMap((node) => (node.type === "text" ? [node] : node.type === "frame" ? textsIn(node.children) : []));

export function textsOf(document: Contents, page: Page): (Node & { type: "text" })[] {
  try {
    return textsIn(resolve(document, page));
  } catch {
    return [];
  }
}

export function around(rects: Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x - x + rect.width)),
    height: Math.max(...rects.map((rect) => rect.y - y + rect.height)),
  };
}
