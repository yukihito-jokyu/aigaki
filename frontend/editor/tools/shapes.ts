import type { Color, Contents, Element, Page } from "../../render/document.ts";
import type { Rect } from "../../render/scene.ts";
import { drawnFrame, nextName, type Tool } from "./frames.ts";
import type { Piece, Point } from "./selection.ts";

export type Shape = "rectangle" | "ellipse" | "line" | "polygon";

export type Placing = { tool: Exclude<Tool, "select">; parent?: Point & { id: string } };

export type Drawn = Rect & { parent?: string } & Pick<Element, "frame" | Shape>;

export const SHAPES: { shape: Shape; name: string; key?: string }[] = [
  { shape: "rectangle", name: "長方形", key: "R" },
  { shape: "ellipse", name: "楕円", key: "O" },
  { shape: "line", name: "直線", key: "L" },
  { shape: "polygon", name: "多角形" },
];

export const shapeShown = (tool: Tool): Shape => SHAPES.find(({ shape }) => shape === tool)?.shape ?? "rectangle";

const solid = (r: number, g: number, b: number): { direct: Color } => ({ direct: { r, g, b, a: 255 } });

export const NEW_FILL = solid(217, 217, 217);
export const NEW_STROKE = { color: solid(29, 36, 51), width: 1 };

const LOOKS: { [tool in Placing["tool"]]: Pick<Element, "frame" | Shape> } = {
  frame: { frame: { mode: "", fill: solid(255, 255, 255) } },
  rectangle: { rectangle: { fill: NEW_FILL, opacity: 100, cornerRadius: { direct: 0 } } },
  ellipse: { ellipse: { fill: NEW_FILL, opacity: 100 } },
  line: { line: { stroke: NEW_STROKE, opacity: 100, rising: false } },
  polygon: { polygon: { fill: NEW_FILL, opacity: 100, sides: 5 } },
};

export const newFrame = (rect: Rect): Drawn => ({ ...rect, ...LOOKS.frame });

export function placingAt(tool: Placing["tool"], under: Piece[]): Placing {
  const parent = tool === "frame" ? undefined : under.filter(({ holds, node }) => holds && node.type === "frame").at(-1)?.node;
  return parent ? { tool, parent: { id: parent.id, x: parent.x, y: parent.y } } : { tool };
}

export function drawnElement({ tool, parent, from, to }: Placing & { from: Point; to: Point }, zoom: number): Drawn | undefined {
  const inside = ({ x, y }: Point) => ({ x: x - (parent?.x ?? 0), y: y - (parent?.y ?? 0) });
  const rect = drawnFrame({ from: inside(from), to: inside(to) }, zoom, tool === "line" ? Math.max : Math.min);
  if (!rect) return undefined;
  const rising = (to.x - from.x) * (to.y - from.y) < 0;
  const look = tool === "line" ? { line: { ...LOOKS.line.line!, rising } } : LOOKS[tool];
  return { ...rect, ...(parent && { parent: parent.id }), ...look };
}

export function nameOfNew(document: Contents, page: Page, { parent, ...drawn }: Drawn): string {
  const holder = parent === undefined ? page : document.elements?.[parent];
  return nextName(document, holder ?? { children: null }, SHAPES.find(({ shape }) => drawn[shape])?.name);
}

export function withDrawn(document: Contents, page: Page, { id, parent, ...drawn }: Drawn & { id: string }): Contents {
  const { elements, pages } = document;
  const holder = parent === undefined ? undefined : elements?.[parent];
  if (elements?.[id] || (parent !== undefined && !holder)) return document;
  const element: Element = { name: "", hidden: false, locked: false, children: null, ...drawn };
  const added = <T extends { children: string[] | null }>(to: T): T => ({ ...to, children: [...(to.children ?? []), id] });
  if (holder) return { ...document, elements: { ...elements, [id]: element, [parent!]: added(holder) } };
  return { ...document, elements: { ...elements, [id]: element }, pages: pages!.map((shown) => (shown.id === page.id ? added(shown) : shown)) };
}
