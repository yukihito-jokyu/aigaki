import type { CanvasKit } from "canvaskit-wasm";

export const FALLBACK = "Noto Sans JP";
const EMOJI = "AppleColorEmoji";

const MOST_BYTES = 1 << 30;

const FONT_FILES = [0x00010000, 0x4f54544f, 0x74727565];

const emoji = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F/u;
const clusters = new Intl.Segmenter("ja", { granularity: "grapheme" });

export type Read = (name: string) => Promise<ArrayBuffer | undefined>;

export type Find = (names: string[]) => Promise<string[]>;

export type Lettering = { text: string; font: string };

export type Run = { text: string; fonts: string[] };

export type Fonts = ReturnType<typeof createFonts>;

export function createFonts(CK: CanvasKit, bundled: ArrayBuffer, read: Read, most = MOST_BYTES) {
  const provider = CK.TypefaceFontProvider.Make();
  const registered = new Set<string>();
  const reading = new Map<string, Promise<void>>();
  const absent = new Set<string>();
  let bytes = 0;

  const register = (name: string, data: ArrayBuffer) => {
    if (!FONT_FILES.includes(new DataView(data).getUint32(0))) return;
    if (bytes + data.byteLength > most) return;
    const readable = CK.Typeface.MakeTypefaceFromData(data);
    if (!readable) return;
    readable.delete();
    provider.registerFont(data, name);
    bytes += data.byteLength;
    registered.add(name);
  };
  register(FALLBACK, bundled);
  if (!registered.has(FALLBACK)) throw new Error("同梱の書体を読み込めません");

  const readOnce = (name: string) => {
    const known = reading.get(name);
    if (known || registered.has(name) || absent.has(name)) return known;
    const started = read(name)
      .then((data) => {
        if (data) register(name, data);
        else absent.add(name);
      })
      .catch(() => {
        reading.delete(name);
      });
    reading.set(name, started);
    return started;
  };
  const usable = (names: string[]) => names.filter((name) => registered.has(name));

  return {
    provider,
    has: (name: string) => name === "" || registered.has(name),
    runsOf({ text, font }: Lettering): Run[] {
      const plain = usable([font, FALLBACK]);
      const colored = usable([EMOJI, font, FALLBACK]);
      if (!emoji.test(text) || colored.length === plain.length) return [{ text, fonts: plain }];
      const runs: Run[] = [];
      for (const { segment } of clusters.segment(text)) {
        const fonts = emoji.test(segment) ? colored : plain;
        const last = runs.at(-1);
        if (last?.fonts === fonts) last.text += segment;
        else runs.push({ text: segment, fonts });
      }
      return runs;
    },
    async prepare(texts: Lettering[]): Promise<boolean> {
      const before = registered.size;
      await Promise.all([...new Set(texts.flatMap(fontsFor))].map(readOnce));
      return registered.size > before;
    },
    async missing(names: string[], find: Find): Promise<string[]> {
      const unsure = names.filter((name) => !registered.has(name) && !absent.has(name));
      if (unsure.length > 0) {
        const found = new Set(await find(unsure));
        for (const name of unsure) if (!found.has(name)) absent.add(name);
      }
      return names.filter((name) => absent.has(name));
    },
  };
}

function fontsFor({ text, font }: Lettering): string[] {
  return [...(font ? [font] : []), ...(emoji.test(text) ? [EMOJI] : [])];
}
