import type { Snapshot } from "./document.ts";
import { createPainter } from "./painter.ts";
import type { Engine } from "./paragraph.ts";
import { resolve, textsIn } from "./scene.ts";

export type Thumbnail = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> };

export async function drawThumbnail(engine: Engine, { document }: Snapshot, box: { width: number; height: number }, closed: () => boolean): Promise<Thumbnail | undefined> {
  if (closed()) return undefined;
  const { CK } = engine;
  const page = document.pages?.[0];
  const nodes = page ? resolve(document, page) : [];
  await engine.fonts.prepare(textsIn(nodes));
  if (closed()) return undefined;
  const painter = createPainter(engine);
  try {
    const content = painter.show(nodes);
    if (!content) return undefined;
    const scale = Math.min(1, box.width / content.width, box.height / content.height);
    const size = {
      width: Math.max(1, Math.round(content.width * scale)),
      height: Math.max(1, Math.round(content.height * scale)),
    };
    const surface = CK.MakeSurface(size.width, size.height)!;
    painter.draw(surface.getCanvas(), CK.TRANSPARENT, content, scale, size);
    const image = surface.makeImageSnapshot();
    const pixels = image.readPixels(0, 0, {
      ...size,
      colorType: CK.ColorType.RGBA_8888,
      alphaType: CK.AlphaType.Unpremul,
      colorSpace: CK.ColorSpace.SRGB,
    })!;
    image.delete();
    surface.dispose();
    return { ...size, pixels: new Uint8ClampedArray(pixels) };
  } finally {
    painter.delete();
  }
}
