import type { Contents, Element, Layout, Page, Vertex } from "../../render/document.ts";
import type { Node } from "../../render/scene.ts";

export const color = (r: number) => ({ r, g: 0, b: 0, a: 255 });

export const element = (x: number, y: number, width: number, height: number, more: Partial<Element> = {}): Element => ({
  name: "",
  x,
  y,
  width,
  height,
  hidden: false,
  locked: false,
  children: null,
  ...more,
});

export const rectangle = (cornerRadius = 0) => ({ rectangle: { fill: { direct: color(1) }, opacity: 100, cornerRadius: { direct: cornerRadius } } });

export const kinds = {
  長方形: rectangle(),
  楕円: { ellipse: { fill: { direct: color(1) }, opacity: 100 } },
  多角形: { polygon: { fill: { direct: color(1) }, opacity: 100, sides: 6 } },
};

export const stroke = { color: { direct: color(4) }, width: 2 };

export const corner = (x: number, y: number): Vertex => ({ x, y, smooth: false });

export const drop = {
  points: [{ ...corner(0, 0), before: { x: 0, y: 25 } }, { ...corner(30, 0), after: { x: 30, y: 25 } }, { x: 15, y: 40, before: { x: 25, y: 40 }, after: { x: 5, y: 40 }, smooth: true }],
  closed: true,
};

export const combined = {
  fill: { direct: color(1) },
  opacity: 100,
  outline: [
    [corner(0, 0), corner(60, 0), corner(60, 60), corner(0, 60)],
    [corner(5, 5), corner(5, 20), corner(20, 20), corner(20, 5)],
  ],
  drawn: { width: 60, height: 60 },
  back: element(0, 0, 60, 60, rectangle()),
  front: element(5, 5, 15, 15, rectangle()),
};

export const layout = (direction: string, [top, right, bottom, left]: number[], gap: number): Layout => {
  const px = (direct: number | undefined) => ({ direct: direct! });
  return { direction, padding: { top: px(top), right: px(right), bottom: px(bottom), left: px(left) }, gap: px(gap), rowGap: px(0) };
};

export const words = (text: string, role = "", more: Partial<Element> = {}) =>
  element(3, 4, 16, 24, { name: `${text}の名前`, text: { text, role, color: { direct: { r: 0, g: 0, b: 0, a: 255 } }, fontSize: { direct: 16 }, font: "", lineHeight: { direct: 24 }, align: "", autoWidth: true }, ...more });

type EveryValue<T> = { [Item in keyof T]-?: T[Item][] };

const strokes = [
  { color: { direct: color(4) }, width: 1 },
  { color: { direct: color(4) }, width: 30 },
  { color: { direct: { ...color(4), a: 0 } }, width: 30 },
];
const look = { fill: [undefined, { direct: color(1) }], stroke: [undefined, ...strokes], opacity: [100, 50, 0] };

export const SIZES = [0, 1e-7, 0.5, 15, 40];

// 種類か、種類ごとの項目を足すと、ここが tsc で失敗する。直し方: 描いた所と押せる所を比べる値を並べる。
export const everyValue: { [Kind in Node["type"]]: EveryValue<NonNullable<Element[Kind]>> } = {
  frame: { mode: [""], fill: look.fill, layout: [undefined, layout("vertical", [5, 5, 5, 5], 5), { ...layout("grid", [5, 5, 5, 5], 5), columns: 2 }], scroll: ["", "vertical", "horizontal"] },
  rectangle: { ...look, cornerRadius: [{ direct: 0 }, { direct: 10 }] },
  ellipse: look,
  line: { stroke: strokes, opacity: look.opacity, rising: [false, true] },
  polygon: { ...look, sides: [3, 5, 60] },
  path: {
    ...look,
    points: [
      drop.points,
      [corner(0, 0), corner(60, 60), corner(60, 0), corner(0, 60)],
      [corner(0, 0), corner(30, 20), corner(60, 0), corner(60, 60), corner(0, 60)],
      [corner(0, 0), corner(60, 0)],
    ],
    closed: [false, true],
  },
  combined: {
    ...look,
    outline: [
      [
        [corner(0, 0), corner(25, 0), corner(25, 40), corner(0, 40)],
        [corner(5, 5), corner(5, 30), corner(20, 30), corner(20, 5)],
        [{ ...corner(30, 0), before: { x: 30, y: 25 } }, { ...corner(60, 0), after: { x: 60, y: 25 } }, { x: 45, y: 40, before: { x: 55, y: 40 }, after: { x: 35, y: 40 }, smooth: true }],
      ],
    ],
    drawn: [{ width: 60, height: 40 }],
    back: [combined.back],
    front: [combined.front],
  },
  text: {
    text: ["注文"],
    role: [""],
    color: [{ direct: color(1) }],
    fontSize: [{ direct: 16 }],
    font: [""],
    lineHeight: [undefined, { direct: 24 }],
    align: ["", "center", "right"],
    autoWidth: [false, true],
  },
  image: { asset: ["photo"], type: ["png"], file: ["写真.png"], width: [100], height: [100] },
};

export const picture = (width: number, height: number) => ({ asset: "photo", type: "png", file: "写真.png", width, height });

const rootsOf = ({ components }: Partial<Contents>): string[] => Object.values(components ?? {}).flatMap((variants) => (variants ?? []).map(({ root }) => root));

const partsBeside = (children: string[], rest: Partial<Contents>): Page[] => {
  const roots = rootsOf(rest).filter((root) => !children.includes(root));
  return roots.length > 0 ? [{ id: "parts", name: "部品", mode: "", children: roots }] : [];
};

export const file = (elements: { [id: string]: Element }, children: string[], rest: Partial<Contents> = {}): Contents => ({
  id: "file",
  name: "",
  mode: "light",
  pages: [{ id: "page", name: "", mode: "", children }, ...partsBeside(children, rest)],
  elements,
  components: {},
  colors: { accent: { name: "", light: color(2), dark: color(3) } },
  numbers: {},
  ...rest,
});

// 下の 2 つの結果は、Go の RegisterComponent と DetachInstances が作る文書と同じ形にする。
export function registered(document: Contents, id: string): Contents {
  const group = document.elements![id]!;
  const original = element(5000, 0, 0, 0, { name: "部品", group: {}, children: group.children });
  const [page, ...others] = document.pages!;
  return {
    ...document,
    pages: [{ ...page!, children: [...page!.children!, "original"] }, ...others],
    elements: { ...document.elements, [id]: { ...group, group: null, children: null, instance: { component: "made", choice: null, texts: null } }, original },
    components: { ...document.components, made: [{ choice: null, root: "original" }] },
  };
}

export function detached(document: Contents, id: string, sizes: { [text: string]: { width: number; height: number } } = {}): Contents {
  const elements = { ...document.elements };
  const instance = elements[id]!;
  const copy = (from: string): string => {
    const as = `${id}の${from}`;
    const { text, children } = elements[from]!;
    const own = text && instance.instance!.texts?.[from];
    elements[as] = { ...elements[from]!, ...(own && { text: { ...text, text: own }, ...sizes[from] }), children: children?.map(copy) ?? null };
    return as;
  };
  const children = document.elements![document.components![instance.instance!.component]![0]!.root]!.children!.map(copy);
  return { ...document, elements: { ...elements, [id]: { ...instance, instance: null, group: {}, children } } };
}

export function inGroup(document: Contents): Contents {
  const [page, ...others] = document.pages!;
  const edited = element(0, 0, 0, 0, { group: {}, children: page!.children });
  return { ...document, pages: [{ ...page!, children: ["edited"] }, ...others], elements: { ...document.elements, edited } };
}

export const asOriginal = (document: Contents): Contents => ({
  ...inGroup(document),
  components: { ...document.components, edited: [{ choice: null, root: "edited" }] },
});

export const everyKind = () =>
  file(
    {
      screen: element(100, 100, 200, 200, { frame: { mode: "" }, children: ["shape", "group", "photo", "button", "circle", "straight", "curved", "drop", "ring", "falling", "rising", "star"] }),
      shape: element(10, 10, 50, 50, rectangle()),
      group: element(100, 0, 0, 0, { group: {}, children: ["label"] }),
      label: element(10, 10, 60, 20, { text: { text: "注文", color: { direct: color(1) }, fontSize: { direct: 16 }, role: "", font: "", align: "", autoWidth: false } }),
      photo: element(150, 150, 100, 100, { image: picture(100, 100) }),
      button: element(10, 100, 1, 1, { instance: { component: "button", choice: null, texts: null } }),
      circle: element(110, 40, 20, 20, { ellipse: { fill: { direct: color(1) }, opacity: 100 } }),
      falling: element(140, 40, 40, 20, { line: { stroke, opacity: 100, rising: false } }),
      rising: element(110, 70, 40, 20, { line: { stroke, opacity: 100, rising: true } }),
      star: element(10, 150, 40, 40, { polygon: { fill: { direct: color(1) }, stroke, opacity: 100, sides: 5 } }),
      straight: element(60, 150, 40, 20, { path: { stroke, opacity: 100, points: [corner(0, 0), corner(20, 20), corner(40, 0)], closed: false } }),
      curved: element(60, 180, 40, 15, { path: { stroke, opacity: 100, points: [corner(0, 0), { ...corner(40, 0), before: { x: 40, y: 20 }, after: { x: 40, y: 9 } }], closed: false } }),
      drop: element(110, 150, 30, 40, { path: { fill: { direct: color(1) }, stroke, opacity: 100, ...drop } }),
      ring: element(110, 100, 30, 30, { combined }),
      root: element(999, 999, 0, 0, { group: {}, children: ["panel"] }),
      panel: element(0, 0, 80, 30, { frame: { mode: "" }, children: ["caption"] }),
      caption: element(60, 5, 40, 20, { text: { text: "押す", color: { direct: color(1) }, fontSize: { direct: 16 }, role: "", font: "", align: "", autoWidth: false } }),
      front: element(400, 100, 50, 50, rectangle()),
    },
    ["screen", "front"],
    { components: { button: [{ choice: null, root: "root" }] } },
  );
