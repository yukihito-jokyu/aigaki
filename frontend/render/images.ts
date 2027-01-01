import type { CanvasKit, Image } from "canvaskit-wasm";

export type Picture = { source: string; width: number; height: number };

export type Size = { width: number; height: number };

export type Decode = (source: string, size: Size) => Promise<Image | undefined>;

export type Pictures = ReturnType<typeof createPictures>;

const MOST_BYTES = 256 * 2 ** 20;
const LONGEST_SIDE = 8192;
const RETRY_AFTER = 1000;

const SIGNATURES = [
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  [0xff, 0xd8, 0xff],
];

const isPicture = (head: Uint8Array) => SIGNATURES.some((signature) => signature.every((byte, at) => head[at] === byte));

export const sourceOf = (file: string, { asset, type }: { asset: string; type: string }) => `/images?${new URLSearchParams({ file, asset, type })}`;

const sizeOf = ({ width, height }: Size, parts: number): Size => ({
  width: Math.max(1, Math.round(width / parts)),
  height: Math.max(1, Math.round(height / parts)),
});

const bytesOf = ({ width, height }: Size) => width * height * 4;

type Used = Picture & { scale: number };

function plan(used: Used[], limit: number): Map<string, number> {
  const parts = new Map(
    used.map(({ source, width, height, scale }) => {
      const enough = 2 ** Math.max(0, Math.floor(Math.log2(1 / scale)));
      const fitting = 2 ** Math.max(0, Math.ceil(Math.log2(Math.max(width, height) / LONGEST_SIDE)));
      return [source, Math.max(enough, fitting)] as const;
    }),
  );
  const total = () => used.reduce((sum, picture) => sum + bytesOf(sizeOf(picture, parts.get(picture.source)!)), 0);
  while (total() > limit) for (const [source, part] of parts) parts.set(source, part * 2);
  return parts;
}

export function createPictures(decode: Decode, limit = MOST_BYTES) {
  const held = new Map<string, { image?: Image; parts: number; bytes: number }>();
  const missed = new Map<string, number>();
  let used = new Map<string, Used>();
  let loading = false;
  let closed = false;

  const drop = (source: string) => {
    held.get(source)?.image?.delete();
    held.delete(source);
  };
  const makeRoom = (needed: number, wanted: Map<string, number>) => {
    const total = () => [...held.values()].reduce((sum, { bytes }) => sum + bytes, needed);
    const hidden = [...held.keys()].filter((source) => !wanted.has(source));
    const larger = [...held].filter(([source, { parts }]) => parts < wanted.get(source)!).map(([source]) => source);
    for (const source of [...hidden, ...larger]) if (total() > limit) drop(source);
  };

  return {
    begin() {
      used = new Map();
      for (const [source, at] of missed) if (performance.now() - at > RETRY_AFTER) missed.delete(source);
    },
    use(picture: Picture, scale: number): Image | undefined {
      used.set(picture.source, { ...picture, scale: Math.max(scale, used.get(picture.source)?.scale ?? 0) });
      return held.get(picture.source)?.image;
    },
    settled: () => [...used.keys()].every((source) => held.has(source) || missed.has(source)),
    async load(): Promise<boolean> {
      const wanted = plan([...used.values()], limit);
      const next = [...wanted].find(([source, parts]) => !missed.has(source) && !(held.has(source) && held.get(source)!.parts <= parts));
      if (loading || closed || !next) return false;
      const [source, parts] = next;
      const size = sizeOf(used.get(source)!, parts);
      loading = true;
      const image = await decode(source, size).catch(() => {
        missed.set(source, performance.now());
      });
      loading = false;
      if (closed) {
        image?.delete();
        return false;
      }
      if (missed.has(source)) return this.load();
      if (!image) {
        held.set(source, { bytes: 0, ...held.get(source), parts: 0 });
        return true;
      }
      drop(source);
      makeRoom(bytesOf(size), wanted);
      held.set(source, { image, parts, bytes: bytesOf(size) });
      return true;
    },
    delete() {
      closed = true;
      for (const source of [...held.keys()]) drop(source);
    },
  };
}

async function bitmapOf(source: string, options?: ImageBitmapOptions): Promise<ImageBitmap | undefined> {
  const response = await fetch(source);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`画像を読み込めません: ${response.status}`);
  const original = await response.blob();
  if (!isPicture(new Uint8Array(await original.slice(0, 8).arrayBuffer()))) return undefined;
  return createImageBitmap(original, options).catch(() => undefined);
}

export async function sizeSeen(source: string): Promise<Size | undefined> {
  const bitmap = await bitmapOf(source);
  if (!bitmap) return undefined;
  const { width, height } = bitmap;
  bitmap.close();
  return { width, height };
}

function premultiply(pixels: Uint8ClampedArray) {
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3]!;
    if (alpha === 255) continue;
    for (let color = at; color < at + 3; color++) pixels[color] = (pixels[color]! * alpha) / 255;
  }
}

export const decodeWith =
  (CK: CanvasKit): Decode =>
  async (source, { width, height }) => {
    const bitmap = await bitmapOf(source, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
    if (!bitmap) return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, width, height);
    canvas.width = canvas.height = 0;
    premultiply(data);
    const info = { width, height, alphaType: CK.AlphaType.Premul, colorType: CK.ColorType.RGBA_8888, colorSpace: CK.ColorSpace.SRGB };
    return CK.MakeImage(info, data, width * 4) ?? undefined;
  };
