import type { Contents, Page } from "../../render/document.ts";
import type { Size } from "../../render/images.ts";
import { holdersAt, isCovered, type Piece, type Point } from "./selection.ts";

export type Spot = Point & { page: string; parent?: string };

export type Refused = { file: string; reason: string };

type Taken = Size & { asset: string; type: string; file: string };

export type Seen = { asset: string; file: string; turned: boolean };

const sameShape = (seen: Size, { width, height }: Size) => Math.abs(seen.width * height - seen.height * width) <= Math.max(width, height);

async function look(image: Taken, sizeOf: (image: Taken) => Promise<Size | undefined>): Promise<{ turned: boolean } | { reason: string }> {
  try {
    const size = await sizeOf(image);
    if (!size) return { reason: "broken" };
    if (sameShape(size, image)) return { turned: false };
    if (sameShape(size, { width: image.height, height: image.width })) return { turned: true };
  } catch {}
  return { reason: "unreadable" };
}

export async function lookAt(taken: Taken[], sizeOf: (image: Taken) => Promise<Size | undefined>): Promise<{ seen: Seen[]; refused: Refused[] }> {
  const seen: Seen[] = [];
  const refused: Refused[] = [];
  for (const image of taken) {
    const { asset, file } = image;
    const looked = await look(image, sizeOf);
    if ("reason" in looked) refused.push({ file, ...looked });
    else seen.push({ asset, file, ...looked });
  }
  return { seen, refused };
}

export function spotAt(page: Page, pieces: Piece[], at: Point): Spot {
  const frames = holdersAt(pieces, at).filter((holder) => holder.node.type === "frame" && !isCovered(holder, at));
  const frame = frames.at(-1)?.node;
  return frame ? { page: page.id, parent: frame.id, x: at.x - frame.x, y: at.y - frame.y } : { page: page.id, ...at };
}

export function spotOfTool(document: Contents, page: Page, pieces: Piece[], selected: string[], middle: Point): Spot {
  const [id, ...others] = selected.filter((id) => pieces.some(({ node }) => node.id === id));
  const chosen = id !== undefined && others.length === 0 ? document.elements![id]! : undefined;
  if (chosen?.frame) return { page: page.id, parent: id, x: chosen.width / 2, y: chosen.height / 2 };
  return spotAt(page, pieces, middle);
}

export const cents = (length: number) => Math.round(length * 100) / 100;

export function sized(ratio: Size | null | undefined, side: "width" | "height", length: number, round = cents): { width?: number; height?: number } {
  if (!ratio) return { [side]: length };
  const other = side === "width" ? "height" : "width";
  return { [side]: length, [other]: round((length * ratio[other]) / ratio[side]) };
}

const REASONS: { [reason: string]: string } = {
  type: "は、PNG でも JPEG でもありません。",
  broken: "は、途中で切れているか、壊れています。",
  large: "は、1 億画素か 256 MB を超えています。",
  unreadable: "を読み込めませんでした。",
};

export const notTaken = (refused: Refused[]) => ({
  title: "取り込めない画像がありました",
  reason: refused.map(({ file, reason }) => `「${file}」${REASONS[reason]}`).join("\n"),
});
