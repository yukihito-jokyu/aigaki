import type { Snapshot } from "./document.ts";
import { createPictures } from "./images.ts";
import { createPainter, type Engine } from "./painter.ts";
import { resolve } from "./scene.ts";

export type Thumbnail = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> };

type Box = { width: number; height: number };

let before: Promise<unknown> = Promise.resolve();

export function drawThumbnail(engine: Engine, snapshot: Snapshot, box: Box, wanted: () => boolean): Promise<Thumbnail | undefined> {
  const drawn = before.then(() => (wanted() ? draw(engine, snapshot, box) : undefined));
  before = drawn.catch(() => {});
  return drawn;
}

async function draw(engine: Engine, { document }: Snapshot, box: Box): Promise<Thumbnail | undefined> {
  const { CK } = engine;
  const page = document.pages?.[0];
  const pictures = createPictures(engine.decode);
  const painter = createPainter(engine, pictures);
  try {
    const content = page && painter.show(resolve(document, page));
    if (!content) return undefined;
    const scale = Math.min(1, box.width / content.width, box.height / content.height);
    const size = {
      width: Math.max(1, Math.round(content.width * scale)),
      height: Math.max(1, Math.round(content.height * scale)),
    };
    const surface = CK.MakeSurface(size.width, size.height)!;
    const paint = () => painter.draw(surface.getCanvas(), CK.TRANSPARENT, content, scale, size);
    paint();
    if (await pictures.load()) {
      while (await pictures.load());
      paint();
    }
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
    pictures.delete();
    painter.delete();
  }
}
