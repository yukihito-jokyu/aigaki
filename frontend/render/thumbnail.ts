import type { Snapshot } from "./document.ts";
import { createPictures } from "./images.ts";
import { laidOut } from "./layout.ts";
import { createPainter } from "./painter.ts";
import type { Engine } from "./paragraph.ts";
import { drawPixels } from "./pixels.ts";
import { resolve, textsIn } from "./scene.ts";

export type Thumbnail = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> };

type Box = { width: number; height: number };

let before: Promise<unknown> = Promise.resolve();

export function drawThumbnail(engine: Engine, snapshot: Snapshot, box: Box, wanted: () => boolean): Promise<Thumbnail | undefined> {
  const drawn = before.then(() => (wanted() ? draw(engine, snapshot, box, wanted) : undefined));
  before = drawn.catch(() => {});
  return drawn;
}

async function draw(engine: Engine, { document }: Snapshot, box: Box, wanted: () => boolean): Promise<Thumbnail | undefined> {
  const { CK } = engine;
  const page = document.pages?.[0];
  const shownWith = () => (page ? resolve(laidOut(document, engine), page) : []);
  await engine.fonts.prepare(textsIn(shownWith()));
  if (!wanted()) return undefined;
  const pictures = createPictures(engine.decode);
  const painter = createPainter(engine, pictures);
  try {
    const content = painter.show(shownWith());
    if (!content) return undefined;
    const scale = Math.min(1, box.width / content.width, box.height / content.height);
    const size = {
      width: Math.max(1, Math.round(content.width * scale)),
      height: Math.max(1, Math.round(content.height * scale)),
    };
    const paint = () => drawPixels(CK, size, (canvas) => painter.draw(canvas, CK.TRANSPARENT, content, scale, size));
    let pixels = paint();
    if (await pictures.load()) {
      while (await pictures.load());
      pixels = paint();
    }
    return { ...size, pixels };
  } finally {
    pictures.delete();
    painter.delete();
  }
}
