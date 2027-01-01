import type { Canvas, CanvasKit, GrDirectContext, Surface } from "canvaskit-wasm";

export function createScreen(CK: CanvasKit, canvas: HTMLCanvasElement) {
  let handle = 0;
  let context: GrDirectContext | null = null;
  let surface: Surface | null = null;

  const release = () => {
    surface?.delete();
    context?.releaseResourcesAndAbandonContext();
    context?.delete();
    if (handle > 0) CK.deleteContext(handle);
    surface = null;
    context = null;
    handle = 0;
  };

  const prepare = (width: number, height: number) => {
    if (surface && canvas.width === width && canvas.height === height) return surface;
    surface?.delete();
    surface = null;
    canvas.width = width;
    canvas.height = height;
    handle ||= CK.GetWebGLContext(canvas);
    context ??= handle > 0 ? CK.MakeWebGLContext(handle) : null;
    surface = context && CK.MakeOnScreenGLSurface(context, width, height, CK.ColorSpace.SRGB);
    return surface;
  };

  return {
    draw({ width, height }: { width: number; height: number }, paint: (canvas: Canvas) => void): boolean {
      let surface: Surface | null = null;
      try {
        surface = prepare(width, height);
      } catch {}
      if (!surface) {
        release();
        return false;
      }
      paint(surface.getCanvas());
      surface.flush();
      return true;
    },
    release,
    close() {
      const made = handle > 0;
      release();
      if (made) (canvas.getContext("webgl2") ?? canvas.getContext("webgl"))?.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
