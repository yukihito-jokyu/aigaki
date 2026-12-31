import type { Contents } from "../render/document.ts";
import { type LaidOut, laidOut, laidOutWithFonts, opened } from "../render/layout.ts";
import type { Engine } from "../render/paragraph.ts";
import { hoverOf, originalOf } from "../render/scene.ts";

export type Design = { document: LaidOut; hovers: Map<string, () => LaidOut>; allHovered: LaidOut };

function hovering(document: Contents, ids: string[]): Contents {
  const elements = { ...document.elements };
  for (const id of ids) {
    const element = elements[id]!;
    const instance = element.instance!;
    const click = [id, hoverOf(document, instance)!, originalOf(document, instance)].map((one) => document.elements![one]!.click).find((click) => click);
    elements[id] = { ...element, click, instance: { ...instance, choice: instance.hover! } };
  }
  return { ...document, elements };
}

export async function designed(engine: Engine, contents: Contents): Promise<Design> {
  const hoverable = Object.keys(contents.elements!).filter((id) => {
    const { instance } = contents.elements![id]!;
    return instance && hoverOf(contents, instance);
  });
  const allHovered = opened(await laidOutWithFonts(engine, hovering(contents, hoverable), true));
  const document = opened(await laidOutWithFonts(engine, contents, true));
  return { document, hovers: new Map(hoverable.map((id) => [id, () => opened(laidOut(hovering(contents, [id]), engine))])), allHovered };
}
