type Table<T> = { [id: string]: T | undefined } | null;

export type Color = { r: number; g: number; b: number; a: number };
export type Modes<T> = { light: T; dark: T };
export type Variable<T> = Modes<T> & { name: string };
export type Value<T> = { variable?: string | null; direct?: T | null };

export type Point = { x: number; y: number };
export type Vertex = Point & { before?: Point | null; after?: Point | null; smooth: boolean };

export type Stroke = { color: Value<Color>; width: number };
type Look = { fill?: Value<Color> | null; stroke?: Stroke | null; opacity: number };

export type Text = {
  text: string;
  role: string;
  color: Value<Color>;
  fontSize: Value<number>;
  font: string;
  lineHeight?: Value<number> | null;
  align: string;
  autoWidth: boolean;
};

export type Layout = {
  direction: string;
  wrap?: boolean;
  columns?: number;
  padding: { top: Value<number>; right: Value<number>; bottom: Value<number>; left: Value<number> };
  gap: Value<number>;
  rowGap: Value<number>;
};

export type Click = { frame?: string | null; overlay?: boolean; effect: string; seconds: number };

export type Element = {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  widthBy?: string;
  heightBy?: string;
  hidden: boolean;
  locked: boolean;
  children: string[] | null;
  click?: Click | null;
  frame?: { mode: string; fill?: Value<Color> | null; layout?: Layout | null; scroll?: string } | null;
  rectangle?: (Look & { cornerRadius: Value<number> }) | null;
  ellipse?: Look | null;
  line?: { stroke: Stroke; opacity: number; rising: boolean } | null;
  polygon?: (Look & { sides: number }) | null;
  path?: (Look & { points: Vertex[] | null; closed: boolean }) | null;
  combined?: (Look & { outline: (Vertex[] | null)[] | null; drawn: { width: number; height: number }; back: Element; front: Element }) | null;
  text?: Text | null;
  image?: { asset: string; type: string; file: string; width: number; height: number } | null;
  instance?: { component: string; choice: string[] | null; texts: Table<string>; hover?: string[] | null } | null;
  group?: object | null;
};

export type Page = { id: string; name: string; mode: string; children: string[] | null };

export type Contents = {
  id: string;
  name: string;
  mode: string;
  pages: Page[] | null;
  elements: Table<Element>;
  components: Table<{ choice: string[] | null; root: string }[] | null>;
  axes?: Table<string[] | null>;
  colors: Table<Variable<Color>>;
  numbers: Table<Variable<number>>;
};

export type Snapshot = { document: Contents; revision: number };
