import { type Chosen, resizable } from "../tools/selection.ts";
import { type Face, faceOf, nearest } from "./faces.ts";
import { type ElementChange, withHex } from "./values.ts";

export type Length = "x" | "y" | "width" | "height";

export type Section = { title: string; lengths: Length[] };

export function sectionsOf(chosen: Chosen[]): Section[] {
  if (chosen.length > 0 && chosen.every(({ text }) => text)) return [{ title: "色", lengths: [] }, { title: "位置", lengths: ["x", "y"] }];
  const [first, ...others] = chosen;
  const screen = others.length === 0 && !!first?.screen;
  const place: Section[] = screen
    ? [{ title: "位置", lengths: ["x", "y"] }, { title: "画面の大きさ", lengths: ["width", "height"] }]
    : chosen.every(resizable)
      ? [{ title: "位置とサイズ", lengths: ["x", "y", "width", "height"] }]
      : [{ title: "位置", lengths: ["x", "y"] }];
  const filled = chosen.every(({ frame, rectangle }) => frame || rectangle);
  return filled ? [...place, { title: screen ? "背景" : "塗り", lengths: [] }] : place;
}

export const nameOf = (chosen: Chosen[]): string | undefined => (chosen.length === 1 ? chosen[0]!.name : undefined);

export const changeAll = (chosen: Chosen[], changeOf: (element: Chosen) => ElementChange): { [id: string]: ElementChange } =>
  Object.fromEntries(chosen.map((element) => [element.id, changeOf(element)]));

export const fillAll = (chosen: Chosen[], hex: string) => changeAll(chosen, ({ fill }) => ({ fill: withHex(hex, fill) }));

export const familyAll = (chosen: Chosen[], faces: Face[], family: string) =>
  changeAll(chosen, ({ letters }) => ({ font: nearest(faces, family, faceOf(faces, letters!.font))?.name ?? family }));
