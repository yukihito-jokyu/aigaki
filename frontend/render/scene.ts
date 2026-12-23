import type { Color, Contents, Modes, Page, Value } from "./document.ts";

export type Rect = { x: number; y: number; width: number; height: number };

export type Node = Rect &
  (
    | { type: "frame"; fill?: Color; children: Node[] }
    | { type: "rectangle"; fill?: Color; radius: number }
    | { type: "text"; text: string; color: Color; fontSize: number }
    | { type: "image" }
  );

type Place = { x: number; y: number; mode: string; texts: { [role: string]: string | undefined } };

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
    const box = { x: place.x, y: place.y, width: element.width, height: element.height };
    if (frame) {
      const mode = frame.mode || place.mode;
      const fill = frame.fill ? pick(frame.fill, document.colors, mode) : undefined;
      return [{ ...box, type: "frame", fill, children: nodes(element.children, { ...place, mode }) }];
    }
    if (rectangle) {
      const fill = rectangle.fill ? pick(rectangle.fill, document.colors, place.mode) : undefined;
      return [{ ...box, type: "rectangle", fill, radius: pick(rectangle.cornerRadius, document.numbers, place.mode) }];
    }
    if (text) {
      return [
        {
          ...box,
          type: "text",
          text: Object.hasOwn(place.texts, text.role) ? place.texts[text.role]! : text.text,
          color: pick(text.color, document.colors, place.mode),
          fontSize: pick(text.fontSize, document.numbers, place.mode),
        },
      ];
    }
    if (image) return [{ ...box, type: "image" }];
    if (instance) {
      const choice = instance.choice ?? [];
      const variant = document.components![instance.component]!.find((variant) =>
        choice.every((option, axis) => option === variant.choice![axis]),
      )!;
      return at(variant.root, { ...place, texts: instance.texts ?? {} });
    }
    return nodes(element.children, place);
  };

  return nodes(page.children, { x: 0, y: 0, mode: page.mode || document.mode, texts: {} });
}

export function around(rects: Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}
