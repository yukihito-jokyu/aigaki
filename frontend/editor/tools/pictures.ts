import type { Contents, Element, Page } from "../../render/document.ts";
import { type Piece, type Point, piecesAt } from "./selection.ts";

export type Spot = Point & { page: string; parent?: string };

export type Refused = { file: string; reason: string };

export function spotAt(document: Contents, page: Page, pieces: Piece[], at: Point): Spot {
  const frame = piecesAt(pieces, at).filter(({ node }) => document.elements![node.id]!.frame).at(-1)?.node;
  return frame ? { page: page.id, parent: frame.id, x: at.x - frame.x, y: at.y - frame.y } : { page: page.id, ...at };
}

export function spotOfTool(document: Contents, page: Page, pieces: Piece[], selected: string[], middle: Point): Spot {
  const [id, ...others] = selected.filter((id) => pieces.some(({ node }) => node.id === id));
  const chosen = id !== undefined && others.length === 0 ? document.elements![id]! : undefined;
  if (chosen?.frame) return { page: page.id, parent: id, x: chosen.width / 2, y: chosen.height / 2 };
  return spotAt(document, page, pieces, middle);
}

export const cents = (length: number) => Math.round(length * 100) / 100;

export function sized({ image }: Element, side: "width" | "height", length: number): { width?: number; height?: number } {
  if (!image) return { [side]: length };
  const other = side === "width" ? "height" : "width";
  return { [side]: length, [other]: cents((length * image[other]) / image[side]) };
}

const REASONS: { [reason: string]: string } = {
  type: "は、PNG でも JPEG でもありません。",
  broken: "は、途中で切れているか、壊れています。",
  large: "は、1 億画素を超えています。",
  unreadable: "を読み込めませんでした。",
};

export const notTaken = (refused: Refused[]) => ({
  title: "取り込めない画像がありました",
  reason: refused.map(({ file, reason }) => `「${file}」${REASONS[reason]}`).join("\n"),
});
