import type { Canvas, CanvasKit } from "canvaskit-wasm";

export function drawPixels(CK: CanvasKit, { width, height }: { width: number; height: number }, paint: (canvas: Canvas) => void) {
  const surface = CK.MakeSurface(width, height)!;
  const canvas = surface.getCanvas();
  try {
    paint(canvas);
    const info = { width, height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
    return new Uint8ClampedArray(canvas.readPixels(0, 0, info)!);
  } finally {
    surface.dispose();
  }
}
