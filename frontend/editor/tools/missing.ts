import type { Snapshot } from "../../render/document.ts";
import type { LaidOut } from "../../render/layout.ts";
import type { Engine } from "../../render/paragraph.ts";
import { everyText } from "../../render/scene.ts";
import type { Queued, QueuedRevision } from "../../sync/editing.ts";
import { type Changes, saveChanges, Unfit } from "./texts.ts";

export type Missing = { font: string; places: number; locked: number };

export type Replacing = { [font: string]: string };

export const fontsIn = (document: LaidOut): string[] => [...new Set(everyText(document).map(({ font }) => font))].filter((font) => font !== "");

export function checkingOnce(find: (fonts: string[]) => Promise<string[]>, tell: (fonts: string[]) => void) {
  let checked = false;
  return (document: LaidOut | undefined, missing: string[]) => {
    if (!document) return;
    if (missing.length > 0 && placesOf(document, missing).length === 0) tell([]);
    if (checked) return;
    checked = true;
    find(fontsIn(document)).then((fonts) => fonts.length > 0 && tell(fonts), () => {});
  };
}

export function placesOf(document: LaidOut, fonts: string[]): Missing[] {
  const texts = everyText(document);
  return fonts
    .map((font) => {
      const places = texts.filter((text) => text.font === font);
      return { font, places: places.length, locked: places.filter(({ locked }) => locked).length };
    })
    .filter(({ places }) => places > 0);
}

export const choosable = ({ places, locked }: Missing) => places > locked;

export const replaced = (document: LaidOut, fonts: Replacing): Changes =>
  Object.fromEntries(
    everyText(document)
      .filter(({ font, locked }) => !locked && fonts[font] !== undefined)
      .map(({ id, font }) => [id, { font: fonts[font] }]),
  );

export function saveReplaced(engine: Engine, load: () => Promise<Queued<Snapshot>>, fonts: Replacing, change: (revision: QueuedRevision, changes: Changes) => Promise<number>) {
  const changesOf = (document: LaidOut) => {
    const changes = replaced(document, fonts);
    if (Object.keys(changes).length === 0) throw new Unfit("書体を変えられませんでした。選び直した文字は、消えたか、ロック中です。");
    return changes;
  };
  return saveChanges(engine, load, changesOf, change);
}
