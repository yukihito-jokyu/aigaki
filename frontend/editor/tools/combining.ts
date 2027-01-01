import { combined, type Combining } from "../../render/combine.ts";
import type { Page } from "../../render/document.ts";
import { type LaidOut, staysFrom } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import type { Node } from "../../render/scene.ts";
import { piecesOf } from "./selection.ts";
import { Unfit } from "./texts.ts";

export function combinationOf(document: LaidOut, page: Page | undefined, ids: string[], how: Combining) {
  const [back, front] = piecesOf(document, page).map(({ node }) => node).filter((node): node is Node => ids.includes(node.id));
  if (!back || !front) throw new Error("合わせる図形がない");
  const shape = combined(how, back, front);
  if (!shape) throw new Unfit("残る形がありません。");
  return { back: back.id, front: front.id, at: shape.box, outline: shape.outline };
}

export async function sendCombined(
  document: LaidOut,
  page: Page | undefined,
  ids: string[],
  how: Combining,
  load: () => Promise<Engine>,
  send: (made: ReturnType<typeof combinationOf>, staysFrom: number) => Promise<number>,
): Promise<number> {
  const engine = await load();
  return send(combinationOf(document, page, ids, how), staysFrom(document, ids, engine));
}
