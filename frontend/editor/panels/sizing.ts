import type { Contents } from "../../render/document.ts";
import { isFlat } from "../../render/path.ts";
import { sized } from "../tools/pictures.ts";
import type { Chosen } from "../tools/selection.ts";
import { changeAll } from "./sections.ts";
import { common, type ElementChange, type Mixed } from "./values.ts";

export type Side = "width" | "height";

export const SIZINGS = [
  { value: "", name: "固定" },
  { value: "fill", name: "親に合わせる" },
  { value: "hug", name: "内容に合わせる" },
];

const BY = { width: "widthBy", height: "heightBy" } as const;

const SIDES: { [side: string]: string } = { width: "幅", height: "高さ" };

const isStraight = ({ path }: Chosen, side: Side) => !!path && isFlat(path, side);

const canFill = (chosen: Chosen, side: Side) =>
  chosen.laid && !chosen.group && !chosen.image && !(chosen.text && side === "height") && !isStraight(chosen, side);

const canBe = (chosen: Chosen, side: Side, sizing: string) =>
  sizing === "" || (sizing === "fill" ? canFill(chosen, side) : !!chosen.frame?.layout);

export const sizingsOf = (chosen: Chosen[], side: Side) => SIZINGS.filter(({ value }) => chosen.every((element) => canBe(element, side, value)));

export const sizingOf = (chosen: Chosen[], side: Side): string | Mixed => common(chosen.map((element) => element[BY[side]] ?? ""));

export const sizeBy = (chosen: Chosen[], side: Side, sizing: string) =>
  changeAll(chosen, ({ text }): ElementChange => ({ [BY[side]]: sizing, ...(text && sizing === "fill" && { autoWidth: false }) }));

export const resizeAll = (chosen: Chosen[], side: Side, length: number) =>
  changeAll(chosen, (element) => (isStraight(element, side) ? {} : { ...sized(element.image, side, length), [BY[side]]: "" }));

export const textWidthOf = ({ text, widthBy }: Chosen): string => (widthBy === "fill" ? "fill" : text!.autoWidth ? "auto" : "fixed");

export const widenText = (chosen: Chosen[], to: string) =>
  changeAll(chosen, () => ({ autoWidth: to === "auto", widthBy: to === "fill" ? "fill" : "" }));

export function refusalOf<Failure extends { reason: string }>(failure: Failure, { cause }: Error, { elements }: Contents): Failure {
  const { parent, child, side } = Object(cause) as { parent?: string; child?: string; side?: string };
  if (!parent || !child || !side) return failure;
  const nameOf = (id: string) => (elements?.[id] ? `「${elements[id].name}」` : "貼り付ける要素");
  const size = SIDES[side];
  const reason = `${nameOf(parent)}の${size}は「内容に合わせる」、その中の${nameOf(child)}の${size}は「親に合わせる」なので、大きさが決まりません。どちらかの${size}を「固定」にしてください。`;
  return { ...failure, reason };
}
