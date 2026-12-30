import type { CanvasKit, InputColor, Paragraph } from "canvaskit-wasm";
import type { Fonts, Lettering } from "./fonts.ts";
import type { Decode } from "./images.ts";

export type Align = "" | "center" | "right";

export type Letters = Lettering & { fontSize: number; lineHeight?: number; align: Align; autoWidth: boolean };

export type Engine = { CK: CanvasKit; fonts: Fonts; loaded?: number; decode: Decode };

export type Point = { x: number; y: number };

const UNBROKEN = 1_000_000;

export function layOut({ CK, fonts }: Engine, { fontSize, lineHeight, align, autoWidth, ...lettering }: Letters, width: number, color: InputColor = CK.BLACK): Paragraph {
  const spacing = lineHeight === undefined ? {} : { heightMultiplier: lineHeight / fontSize, halfLeading: true };
  const styleOf = (fontFamilies: string[]) => ({ color, fontFamilies, fontSize, ...spacing });
  const runs = fonts.runsOf(lettering);
  const base = styleOf(fonts.runsOf({ ...lettering, text: "" })[0]!.fonts);
  const builder = CK.ParagraphBuilder.MakeFromFontProvider(
    new CK.ParagraphStyle({
      textAlign: { "": CK.TextAlign.Left, center: CK.TextAlign.Center, right: CK.TextAlign.Right }[align],
      textStyle: base,
      ...("heightMultiplier" in spacing && {
        strutStyle: { strutEnabled: true, forceStrutHeight: true, fontFamilies: base.fontFamilies, fontSize, ...spacing },
      }),
      replaceTabCharacters: true,
    }),
    fonts.provider,
  );
  for (const run of runs) {
    builder.pushStyle(new CK.TextStyle(styleOf(run.fonts)));
    builder.addText(run.text);
    builder.pop();
  }
  const paragraph = builder.build();
  builder.delete();
  paragraph.layout(autoWidth ? UNBROKEN : width);
  if (autoWidth) paragraph.layout(Math.ceil(paragraph.getMaxIntrinsicWidth()));
  return paragraph;
}

export function sizeOf(engine: Engine, letters: Letters, width: number): { width: number; height: number } {
  const paragraph = layOut(engine, letters, width);
  const size = { width: letters.autoWidth ? paragraph.getMaxWidth() : width, height: Math.ceil(paragraph.getHeight()) };
  paragraph.delete();
  return size;
}

export const fits = ({ fontSize }: Letters, { height }: { height: number }) => fontSize > 0 && height > 0 && height < Infinity;

export type Caret = Point & { height: number; line: number };

export type Place = { at: number; upstream: boolean };

export type Lines = ReturnType<typeof linesOf>;

export function linesOf({ CK }: Engine, paragraph: Paragraph, text: string) {
  const metrics = paragraph.getLineMetrics();
  const startOf = (line: number) => (line === 0 ? 0 : metrics[line - 1]!.endIncludingNewline);
  const lines = metrics.map(({ endIndex, baseline, ascent, descent, left }, line) => ({
    start: startOf(line),
    end: endIndex > startOf(line) && text[endIndex - 1] === "\n" ? endIndex - 1 : endIndex,
    top: baseline - ascent,
    height: ascent + descent,
    left,
  }));
  if (lines.length === 0) lines.push({ start: 0, end: 0, top: 0, height: paragraph.getHeight(), left: 0 });

  const lineAt = ({ at, upstream }: Place) => {
    const line = lines.filter(({ start }) => start <= at).length - 1;
    return upstream && line > 0 && lines[line]!.start === at && text[at - 1] !== "\n" ? line - 1 : line;
  };
  return {
    last: lines.length - 1,
    caret(place: Place): Caret {
      const line = lineAt(place);
      const { start, top, height, left } = lines[line]!;
      const before = place.at > start ? paragraph.getGlyphInfoAt(place.at - 1) : null;
      return { x: before ? before.graphemeLayoutBounds[2]! : left, y: top, height, line };
    },
    edges(line: number): { start: Place; end: Place } {
      const { start, end } = lines[line]!;
      const wrapped = lines[line + 1]?.start === end;
      return { start: { at: start, upstream: false }, end: { at: Math.min(end, text.length), upstream: wrapped } };
    },
    placeAt({ x, y }: Point): Place {
      const { pos, affinity } = paragraph.getGlyphPositionAtCoordinate(x, y);
      return { at: pos, upstream: affinity === CK.Affinity.Upstream };
    },
    boxes: (from: number, to: number) =>
      paragraph.getRectsForRange(from, to, CK.RectHeightStyle.Max, CK.RectWidthStyle.Tight).map(({ rect: [left, top, right, bottom] }) => ({
        x: left!,
        y: top!,
        width: right! - left!,
        height: bottom! - top!,
      })),
  };
}
