import type { Color, Contents, Element, Layout, Modes, Page, Point, Stroke, Text, Value } from "./document.ts";
import { type Picture, sourceOf } from "./images.ts";
import type { LaidOut } from "./layout.ts";
import type { Align, Letters } from "./paragraph.ts";
import { fitted, fittedAll, type PathShape } from "./path.ts";

export type Rect = { x: number; y: number; width: number; height: number };

export type { Point };

export type Spacing = { direction: string; wrap: boolean; columns: number; gap: number; rowGap: number; top: number; right: number; bottom: number; left: number };

export type Look = { fill?: Color; stroke?: { color: Color; width: number }; opacity: number };

export type Node = Rect & { id: string; locked: boolean } &
  (
    | { type: "frame"; fill?: Color; spacing?: Spacing; children: Node[] }
    | ({ type: "rectangle"; radius: number } & Look)
    | ({ type: "ellipse" } & Look)
    | ({ type: "line"; ends: [Point, Point] } & Look)
    | ({ type: "polygon"; corners: Point[] } & Look)
    | ({ type: "path" } & PathShape & Look)
    | ({ type: "combined"; contours: PathShape[] } & Look)
    | ({ type: "text"; color: Color } & Letters)
    | { type: "image"; picture: Picture }
  );

export type ImageNode = Node & { type: "image" };

type Texts = { [role: string]: string | undefined };

type Place = { x: number; y: number; mode: string; texts: Texts; locked: boolean; instance?: string };

export function pick<T>(value: Value<T>, table: { [id: string]: Modes<T> | undefined } | null, mode: string): T {
  const variable = value.variable == null ? undefined : table![value.variable]!;
  if (!variable) return value.direct!;
  return mode === "dark" ? variable.dark : variable.light;
}

export const lettersOf = ({ numbers }: Contents, { text, font, fontSize, lineHeight, align, autoWidth }: Text, mode: string): Letters => ({
  text,
  fontSize: pick(fontSize, numbers, mode),
  font,
  lineHeight: lineHeight ? pick(lineHeight, numbers, mode) : undefined,
  align: align as Align,
  autoWidth,
});

export function spacingOf({ numbers }: Contents, { direction, wrap = false, columns = 0, gap, rowGap, padding }: Layout, mode: string): Spacing {
  const lengthOf = (value: Value<number>) => pick(value, numbers, mode);
  return {
    direction,
    wrap,
    columns,
    gap: lengthOf(gap),
    rowGap: lengthOf(rowGap),
    top: lengthOf(padding.top),
    right: lengthOf(padding.right),
    bottom: lengthOf(padding.bottom),
    left: lengthOf(padding.left),
  };
}

export const originalOf = ({ components }: Contents, { component, choice }: NonNullable<Element["instance"]>): string =>
  components![component]!.find((variant) => (choice ?? []).every((option, axis) => option === variant.choice![axis]))!.root;

export const hoverOf = (document: Contents, instance: NonNullable<Element["instance"]>): string | undefined =>
  instance.hover?.length ? originalOf(document, { ...instance, choice: instance.hover }) : undefined;

export const roleOf = (id: string, { role }: Text): string => role || id;

export const ownText = (texts: Texts | null | undefined, id: string, text: Text): string | undefined =>
  texts && Object.hasOwn(texts, roleOf(id, text)) ? texts[roleOf(id, text)] : undefined;

export const partOf = (instance: string, id: string) => `${instance}/${id}`;

export function resolve(document: LaidOut, page: Page, hiddenToo = false): Node[] {
  const lookOf = (of: { fill?: Value<Color> | null; stroke?: Stroke | null; opacity: number }, mode: string): Look => ({
    fill: of.fill ? pick(of.fill, document.colors, mode) : undefined,
    stroke: of.stroke ? { color: pick(of.stroke.color, document.colors, mode), width: of.stroke.width } : undefined,
    opacity: of.opacity,
  });

  const rectOf = (id: string, { instance }: Place): Rect => (instance && document.parts?.get(partOf(instance, id))) || document.elements![id]!;

  const nodes = (ids: string[] | null, place: Place): Node[] =>
    (ids ?? []).flatMap((id) => {
      const rect = rectOf(id, place);
      return at(id, { ...place, x: place.x + rect.x, y: place.y + rect.y });
    });

  const at = (id: string, place: Place): Node[] => {
    const element = document.elements![id]!;
    if (element.hidden && !hiddenToo) return [];
    const { frame, rectangle, ellipse, line, polygon, path, combined, text, image, instance } = element;
    const locked = place.locked || (!place.instance && element.locked);
    const { width, height } = rectOf(id, place);
    const box = { id: place.instance ?? id, locked, x: place.x, y: place.y, width, height };
    if (frame) {
      const mode = frame.mode || place.mode;
      const fill = frame.fill ? pick(frame.fill, document.colors, mode) : undefined;
      const spacing = frame.layout && { spacing: spacingOf(document, frame.layout, mode) };
      return [{ ...box, type: "frame", fill, ...spacing, children: nodes(element.children, { ...place, mode, locked }) }];
    }
    const inside = () => nodes(element.children, { ...place, locked });
    if (rectangle) {
      const radius = pick(rectangle.cornerRadius, document.numbers, place.mode);
      return [{ ...box, type: "rectangle", ...lookOf(rectangle, place.mode), radius }, ...inside()];
    }
    if (ellipse) return [{ ...box, type: "ellipse", ...lookOf(ellipse, place.mode) }, ...inside()];
    if (line) return [{ ...box, type: "line", ...lookOf(line, place.mode), ends: endsOf(box, line.rising) }];
    if (polygon) return [{ ...box, type: "polygon", ...lookOf(polygon, place.mode), corners: cornersOf(box, polygon.sides) }, ...inside()];
    if (path) return [{ ...box, type: "path", ...lookOf(path, place.mode), ...fitted(path, box) }];
    if (combined) return [{ ...box, type: "combined", ...lookOf(combined, place.mode), contours: fittedAll(combined, box) }];
    if (text) {
      return [
        {
          ...box,
          type: "text",
          ...lettersOf(document, text, place.mode),
          text: ownText(place.texts, id, text) ?? text.text,
          color: pick(text.color, document.colors, place.mode),
        },
      ];
    }
    if (image) {
      const source = sourceOf(document.id, image);
      return [{ ...box, type: "image", picture: { source, width: image.width, height: image.height } }];
    }
    if (instance) return place.instance ? [] : nodes(document.elements![originalOf(document, instance)]!.children, { ...place, texts: instance.texts ?? {}, locked, instance: id });
    return inside();
  };

  return nodes(page.children, { x: 0, y: 0, mode: page.mode || document.mode, texts: {}, locked: false });
}

export const endsOf = ({ x, y, width, height }: Rect, rising: boolean): [Point, Point] => [
  { x, y: rising ? y + height : y },
  { x: x + width, y: rising ? y : y + height },
];

export function cornersOf({ x, y, width, height }: Rect, sides: number): Point[] {
  const round = Array.from({ length: sides }, (_, i) => {
    const angle = (2 * Math.PI * i) / sides;
    return { x: Math.sin(angle), y: -Math.cos(angle) };
  });
  const [left, right] = [Math.min(...round.map((at) => at.x)), Math.max(...round.map((at) => at.x))];
  const [top, bottom] = [Math.min(...round.map((at) => at.y)), Math.max(...round.map((at) => at.y))];
  return round.map((at) => ({ x: x + ((at.x - left) / (right - left)) * width, y: y + ((at.y - top) / (bottom - top)) * height }));
}

export const MITER_LIMIT = 4;

export const grown = ({ x, y, width, height }: Rect, stroke: Look["stroke"]): Rect => {
  const by = (stroke?.width ?? 0) / 2;
  return { x: x - by, y: y - by, width: width + by * 2, height: height + by * 2 };
};

export const textsIn = (nodes: Node[]): (Node & { type: "text" })[] =>
  nodes.flatMap((node) => (node.type === "text" ? [node] : node.type === "frame" ? textsIn(node.children) : []));

export function textsOf(document: LaidOut, page: Page, hiddenToo = false): (Node & { type: "text" })[] {
  try {
    return textsIn(resolve(document, page, hiddenToo));
  } catch {
    return [];
  }
}

export function everyText(document: LaidOut): (Node & { type: "text" })[] {
  return (document.pages ?? []).flatMap((page) => textsOf(document, page, true)).filter(({ id }) => document.elements![id]!.text);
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
