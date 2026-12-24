import { useEffect, useRef } from "react";
import { loadEngine } from "../render/load.ts";
import { drawThumbnail } from "../render/thumbnail.ts";
import { readFile } from "../sync/documents.ts";

const WIDTH = 270;
const HEIGHT = 150;

export function Thumbnail({ fileId, revision }: { fileId: string; revision: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let closed = false;
    const draw = async () => {
      const [engine, snapshot] = await Promise.all([loadEngine(), readFile(fileId)]);
      const shown = canvas.current;
      if (closed || !shown) return;
      const density = devicePixelRatio;
      const drawn = await drawThumbnail(engine, snapshot, { width: WIDTH * density, height: HEIGHT * density }, () => !closed);
      if (closed) return;
      shown.width = drawn?.width ?? 0;
      shown.height = drawn?.height ?? 0;
      shown.style.width = `${shown.width / density}px`;
      if (drawn) shown.getContext("2d")!.putImageData(new ImageData(drawn.pixels, drawn.width, drawn.height), 0, 0);
    };
    draw().catch(() => {});
    return () => {
      closed = true;
    };
  }, [fileId, revision]);

  return <canvas ref={canvas} width={0} height={0} aria-hidden="true" />;
}
