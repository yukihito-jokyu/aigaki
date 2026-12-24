import { type Chosen, resizable, tidy } from "../tools/selection.ts";
import { type ElementChange, withHex } from "./values.ts";

export type Length = "x" | "y" | "width" | "height";

export type Section = { title: string; lengths: Length[] };

export function sectionsOf(chosen: Chosen[]): Section[] {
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

const offsetOf = ({ offset }: Chosen, item: Length) => (item === "x" || item === "y" ? offset?.[item] : undefined);

export function lengthOf(element: Chosen, item: Length): number {
  const offset = offsetOf(element, item);
  return offset === undefined ? element[item] : tidy(element[item] + offset);
}

export const lengthAll = (chosen: Chosen[], item: Length, value: number) =>
  changeAll(chosen, (element) => {
    const offset = offsetOf(element, item);
    return { [item]: offset === undefined ? value : tidy(value - offset) };
  });

export const fillAll = (chosen: Chosen[], hex: string) => changeAll(chosen, ({ fill }) => ({ fill: withHex(hex, fill) }));
