import type { Contents, Element } from "../../render/document.ts";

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

export const rectangle = (cornerRadius = 0) => ({ rectangle: { fill: { direct: color(1) }, cornerRadius: { direct: cornerRadius } } });

export const picture = (width: number, height: number) => ({ asset: "photo", type: "png", file: "写真.png", width, height });

export const file = (elements: { [id: string]: Element }, children: string[], rest: Partial<Contents> = {}): Contents => ({
  id: "file",
  name: "",
  mode: "light",
  pages: [{ id: "page", mode: "", children }],
  elements,
  components: {},
  colors: { accent: { light: color(2), dark: color(3) } },
  numbers: {},
  ...rest,
});

export const everyKind = () =>
  file(
    {
      screen: element(100, 100, 200, 200, { frame: { mode: "" }, children: ["shape", "group", "photo", "button"] }),
      shape: element(10, 10, 50, 50, rectangle()),
      group: element(100, 0, 0, 0, { children: ["label"] }),
      label: element(10, 10, 60, 20, { text: { text: "注文", color: { direct: color(1) }, fontSize: { direct: 16 }, role: "" } }),
      photo: element(150, 150, 100, 100, { image: picture(100, 100) }),
      button: element(10, 100, 1, 1, { instance: { component: "button", choice: null, texts: null } }),
      root: element(999, 999, 80, 30, { frame: { mode: "" }, children: ["caption"] }),
      caption: element(60, 5, 40, 20, { text: { text: "押す", color: { direct: color(1) }, fontSize: { direct: 16 }, role: "" } }),
      front: element(400, 100, 50, 50, rectangle()),
    },
    ["screen", "front"],
    { components: { button: [{ choice: null, root: "root" }] } },
  );
