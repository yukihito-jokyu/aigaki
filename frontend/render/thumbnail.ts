import type { Snapshot } from "./document.ts";
import { createPainter, type Engine } from "./painter.ts";
import { drawPixels } from "./pixels.ts";
import { resolve } from "./scene.ts";

export type Thumbnail = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> };

export function drawThumbnail(engine: Engine, { document }: Snapshot, box: { width: number; height: number }): Thumbnail | undefined {
  const { CK } = engine;
  const page = document.pages?.[0];
  const painter = createPainter(engine);
  try {
    const content = page && painter.show(resolve(document, page));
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
