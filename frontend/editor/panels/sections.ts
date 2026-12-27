import { type Chosen, resizable, tidy } from "../tools/selection.ts";
import { NEW_FILL, NEW_STROKE } from "../tools/shapes.ts";
import { type Face, faceOf, nearest } from "./faces.ts";
import { type ElementChange, withHex } from "./values.ts";

export type Item = "x" | "y" | "width" | "height" | "cornerRadius" | "sides" | "opacity";

export type Paint = "fill" | "stroke";

export type Section = { title: string; items: Item[]; paint?: Paint; open?: boolean; removable?: boolean };

const shapeOf = ({ rectangle, ellipse, line, polygon }: Chosen) => rectangle ?? ellipse ?? line ?? polygon;

export function sectionsOf(chosen: Chosen[]): Section[] {
  if (chosen.length > 0 && chosen.every(({ text }) => text)) return [{ title: "色", items: [], paint: "fill", open: true }, { title: "位置", items: ["x", "y"] }];
  const [first, ...others] = chosen;
  const screen = others.length === 0 && !!first?.screen;
  const looks: Item[] = [
    ...(chosen.every(({ rectangle }) => rectangle) ? (["cornerRadius"] as const) : []),
    ...(chosen.every(({ polygon }) => polygon) ? (["sides"] as const) : []),
    ...(chosen.every(shapeOf) ? (["opacity"] as const) : []),
  ];
  const place: Section[] = screen
    ? [{ title: "位置", items: ["x", "y"] }, { title: "画面の大きさ", items: ["width", "height"] }]
    : chosen.every(resizable)
      ? [{ title: "位置とサイズ", items: ["x", "y", "width", "height", ...looks] }]
      : [{ title: "位置", items: ["x", "y"] }];
  const framed = chosen.some(({ frame }) => frame);
  const filled = chosen.every(({ frame, rectangle, ellipse, polygon }) => frame || rectangle || ellipse || polygon);
  const fill: Section = { title: screen ? "背景" : "塗り", items: [], paint: "fill", open: framed || chosen.some(({ fill }) => fill), removable: !framed };
  const stroke: Section = { title: "線", items: [], paint: "stroke", open: chosen.some(({ stroke }) => stroke), removable: !chosen.some(({ line }) => line) };
  return [...place, ...(filled ? [fill] : []), ...(chosen.every(shapeOf) ? [stroke] : [])];
}

const offsetOf = ({ offset }: Chosen, item: Item) => (item === "x" || item === "y" ? offset?.[item] : undefined);

export function valueOf(element: Chosen, item: Item): number {
  if (item === "cornerRadius") return element.radius!;
  if (item === "sides") return element.polygon!.sides;
  if (item === "opacity") return shapeOf(element)!.opacity;
  const offset = offsetOf(element, item);
  return offset === undefined ? element[item] : tidy(element[item] + offset);
}

export const nameOf = (chosen: Chosen[]): string | undefined => (chosen.length === 1 ? chosen[0]!.name : undefined);

export const changeAll = (chosen: Chosen[], changeOf: (element: Chosen) => ElementChange): { [id: string]: ElementChange } =>
  Object.fromEntries(chosen.map((element) => [element.id, changeOf(element)]));

export const lengthAll = (chosen: Chosen[], item: Item, value: number) =>
  changeAll(chosen, (element) => {
    const offset = offsetOf(element, item);
    return { [item]: offset === undefined ? value : tidy(value - offset) };
  });

export const fillAll = (chosen: Chosen[], hex: string) => changeAll(chosen, ({ fill }) => ({ fill: withHex(hex, fill) }));

export const strokeAll = (chosen: Chosen[], hex: string) =>
  changeAll(chosen, ({ stroke }) => ({ addStroke: NEW_STROKE, strokeColor: withHex(hex, stroke?.color) }));

export const widenAll = (chosen: Chosen[], strokeWidth: number) => changeAll(chosen, () => ({ addStroke: NEW_STROKE, strokeWidth }));

export const addPaint = (chosen: Chosen[], paint: Paint) =>
  changeAll(chosen, () => (paint === "fill" ? { fill: NEW_FILL.direct } : { addStroke: NEW_STROKE }));

export const removePaint = (chosen: Chosen[], paint: Paint) => changeAll(chosen, () => (paint === "fill" ? { noFill: true } : { noStroke: true }));

export const familyAll = (chosen: Chosen[], faces: Face[], family: string) =>
  changeAll(chosen, ({ letters }) => ({ font: nearest(faces, family, faceOf(faces, letters!.font))?.name ?? family }));
