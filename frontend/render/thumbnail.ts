import type { Snapshot } from "./document.ts";
import { laidOut } from "./layout.ts";
import { createPainter } from "./painter.ts";
import type { Engine } from "./paragraph.ts";
import { drawPixels } from "./pixels.ts";
import { resolve, textsIn } from "./scene.ts";

export type Thumbnail = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> };

export async function drawThumbnail(engine: Engine, { document }: Snapshot, box: { width: number; height: number }, closed: () => boolean): Promise<Thumbnail | undefined> {
  if (closed()) return undefined;
  const { CK } = engine;
  const page = document.pages?.[0];
  const shownWith = () => (page ? resolve(laidOut(document, engine), page) : []);
  await engine.fonts.prepare(textsIn(shownWith()));
  if (closed()) return undefined;
  const painter = createPainter(engine);
  try {
    const content = painter.show(shownWith());
    if (!content) return undefined;
    const scale = Math.min(1, box.width / content.width, box.height / content.height);
    const size = {
      width: Math.max(1, Math.round(content.width * scale)),
      height: Math.max(1, Math.round(content.height * scale)),
    };
    return { ...size, pixels: drawPixels(CK, size, (canvas) => painter.draw(canvas, CK.TRANSPARENT, content, scale, size)) };
  } finally {
    painter.delete();
  }
}
