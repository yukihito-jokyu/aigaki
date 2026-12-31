import type { Layout } from "../../render/document.ts";
import type { Chosen } from "../tools/selection.ts";
import { NEW_FILL, NEW_STROKE } from "../tools/shapes.ts";
import { type Face, faceOf, nearest } from "./faces.ts";
import { type ElementChange, withHex } from "./values.ts";

export type Item = "x" | "y" | "width" | "height" | "cornerRadius" | "sides" | "opacity";

export type Part = "fill" | "stroke" | "layout";

export type Section = { title: string; items: Item[]; part?: Part; open?: boolean; removable?: boolean };

const shapeOf = ({ rectangle, ellipse, line, polygon, path, combined }: Chosen) => rectangle ?? ellipse ?? line ?? polygon ?? path ?? combined;

export function sectionsOf(chosen: Chosen[]): Section[] {
  const at: Item[] = chosen.some(({ laid }) => laid) ? [] : ["x", "y"];
  const position: Section[] = at.length > 0 ? [{ title: "位置", items: at }] : [];
  if (chosen.length > 0 && chosen.every(({ text }) => text)) return [{ title: "色", items: [], part: "fill", open: true }, ...position];
  const [first, ...others] = chosen;
  const screen = others.length === 0 && !!first?.screen;
  const looks: Item[] = [
    ...(chosen.every(({ rectangle }) => rectangle) ? (["cornerRadius"] as const) : []),
    ...(chosen.every(({ polygon }) => polygon) ? (["sides"] as const) : []),
    ...(chosen.every(shapeOf) ? (["opacity"] as const) : []),
  ];
  const place: Section[] = screen
    ? [...position, { title: "画面の大きさ", items: ["width", "height"] }]
    : chosen.every(({ resizable }) => resizable)
      ? [{ title: at.length > 0 ? "位置とサイズ" : "サイズ", items: [...at, "width", "height", ...looks] }]
      : position;
  const framed = chosen.some(({ frame }) => frame);
  const filled = chosen.every(({ frame, rectangle, ellipse, polygon, path, combined }) => frame || rectangle || ellipse || polygon || path || combined);
  const fill: Section = { title: screen ? "背景" : "塗り", items: [], part: "fill", open: framed || chosen.some(({ fill }) => fill), removable: !framed };
  const stroke: Section = { title: "線", items: [], part: "stroke", open: chosen.some(({ stroke }) => stroke), removable: !chosen.some(({ line }) => line) };
  const layout: Section[] = chosen.length > 0 && chosen.every(({ frame }) => frame)
    ? [{ title: "自動配置", items: [], part: "layout", open: chosen.some(({ spacing }) => spacing), removable: true }]
    : [];
  const modes: Section[] = layout.length > 0 ? [{ title: "ライトとダーク", items: [] }] : [];
  return [...place, ...(screen ? [] : layout), ...(filled ? [fill] : []), ...modes, ...(chosen.every(shapeOf) ? [stroke] : []), ...(screen ? layout : [])];
}

export type Combinable = { separates?: string; refused?: string };

export function combinableOf(chosen: Chosen[]): Combinable | undefined {
  if (chosen.length === 1) return chosen[0]!.combined ? { separates: chosen[0]!.id } : undefined;
  if (chosen.length !== 2 || !chosen.every(shapeOf)) return undefined;
  if (chosen.some(({ line, path }) => line || (path && !path.closed))) return { refused: "閉じた図形を2つ選ぶと、合わせられます。" };
  if (chosen.some(({ children }) => children?.length)) return { refused: "中に要素が入った図形は、合わせられません。" };
  return {};
}

export const paintsOf = (chosen: Chosen[]) => sectionsOf(chosen).filter(({ part }) => part);

export function valueOf(element: Chosen, item: Item): number {
  if (item === "cornerRadius") return element.radius!;
  if (item === "sides") return element.polygon!.sides;
  if (item === "opacity") return shapeOf(element)!.opacity;
  return element[item];
}

export const pictureOf = (chosen: Chosen[]) => (chosen.length === 1 ? chosen[0]!.image : undefined);

export const nameOf = (chosen: Chosen[]): string | undefined => (chosen.length === 1 ? chosen[0]!.name : undefined);

export const changeAll = (chosen: Chosen[], changeOf: (element: Chosen) => ElementChange): { [id: string]: ElementChange } =>
  Object.fromEntries(chosen.map((element) => [element.id, changeOf(element)]));

export const lengthAll = (chosen: Chosen[], item: Item, value: number) =>
  changeAll(chosen, () => ({ [item]: item === "cornerRadius" ? { direct: value } : value }));

export const fillAll = (chosen: Chosen[], hex: string) => changeAll(chosen, ({ fill }) => ({ fill: { direct: withHex(hex, fill) } }));

export const strokeAll = (chosen: Chosen[], hex: string) =>
  changeAll(chosen, ({ stroke }) => ({ addStroke: NEW_STROKE, strokeColor: { direct: withHex(hex, stroke?.color) } }));

export const widenAll = (chosen: Chosen[], strokeWidth: number) => changeAll(chosen, () => ({ addStroke: NEW_STROKE, strokeWidth }));

const NONE = { direct: 0 };
const NEW_LAYOUT: Layout = { direction: "vertical", padding: { top: NONE, right: NONE, bottom: NONE, left: NONE }, gap: { direct: 16 }, rowGap: NONE };

const laidOnly = (chosen: Chosen[]) => chosen.filter(({ spacing }) => spacing);

export const layOut = (chosen: Chosen[], change: Pick<ElementChange, "wrap" | "columns" | "gap" | "rowGap" | "padTop" | "padRight" | "padBottom" | "padLeft">) =>
  changeAll(laidOnly(chosen), () => change);

export type LayoutItem = "columns" | "gap" | "columnGap" | "rowGap" | "wrap";

export function layoutItemsOf(chosen: Chosen[]): LayoutItem[] {
  const grids = laidOnly(chosen).map(({ spacing }) => spacing!.direction === "grid");
  if (grids.every(Boolean)) return ["columns", "columnGap", "rowGap"];
  return grids.some(Boolean) ? [] : ["gap", "wrap"];
}

export const flowTo = (chosen: Chosen[], direction: string) =>
  changeAll(laidOnly(chosen), ({ frame, spacing }) => ({ direction, ...(direction === "grid" && !spacing!.columns && { columns: 2, rowGap: frame!.layout!.gap }) }));

const ADDED: { [part in Part]: ElementChange } = { fill: { fill: NEW_FILL }, stroke: { addStroke: NEW_STROKE }, layout: { addLayout: NEW_LAYOUT } };
const REMOVED: { [part in Part]: ElementChange } = { fill: { noFill: true }, stroke: { noStroke: true }, layout: { noLayout: true } };

export const addPart = (chosen: Chosen[], part: Part) => changeAll(chosen, () => ADDED[part]);

export const removePart = (chosen: Chosen[], part: Part) => changeAll(chosen, () => REMOVED[part]);

export const familyAll = (chosen: Chosen[], faces: Face[], family: string) =>
  changeAll(chosen, ({ letters }) => ({ font: nearest(faces, family, faceOf(faces, letters!.font))?.name ?? family }));
