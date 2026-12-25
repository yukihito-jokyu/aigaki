import type { Canvas, CanvasKit, InputColor, Paragraph } from "canvaskit-wasm";
import type { Color } from "./document.ts";
import { createFonts, type Read } from "./fonts.ts";
import { type Engine, layOut } from "./paragraph.ts";
import { around, type Node, type Rect } from "./scene.ts";

export type Mark = { reach: Rect; draw: (canvas: Canvas, visible: Rect) => void };

export const createEngine = (CK: CanvasKit, font: ArrayBuffer, read: Read): Engine => ({ CK, fonts: createFonts(CK, font, read) });

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function drawVisible(canvas: Canvas, marks: Mark[], visible: Rect) {
  for (const mark of marks) if (overlaps(mark.reach, visible)) mark.draw(canvas, visible);
}

export function frameMark(CK: CanvasKit, frame: Rect, fill: Color | undefined, children: Mark[]): Mark {
  const rect = CK.XYWHRect(frame.x, frame.y, frame.width, frame.height);
  return {
    reach: frame,
    draw: (canvas, visible) => {
      canvas.save();
      canvas.clipRect(rect, CK.ClipOp.Intersect, true);
      canvas.saveLayer();
      if (fill) canvas.drawColor(colorOf(CK, fill), CK.BlendMode.SrcOver);
      drawVisible(canvas, children, visible);
      canvas.restore();
      canvas.restore();
    },
  };
}

const colorOf = (CK: CanvasKit, { r, g, b, a }: Color) => CK.Color(r, g, b, a / 255);

export function createPainter(engine: Engine) {
  const { CK, fonts } = engine;
  const paint = new CK.Paint();
  paint.setAntiAlias(true);
  let paragraphs = new Map<string, Paragraph>();
  let marks: Mark[] = [];

  return {
    show(nodes: Node[]): Rect | undefined {
      const kept = new Map<string, Paragraph>();
      const markOf = (node: Node): Mark => {
        const { x, y, width, height } = node;
        const rect = CK.XYWHRect(x, y, width, height);
        switch (node.type) {
          case "frame":
            return frameMark(CK, { x, y, width, height }, node.fill, node.children.map(markOf));
          case "rectangle": {
            const { fill, radius } = node;
            const outline = CK.RRectXY(rect, radius, radius);
            return {
              reach: node,
              draw: (canvas) => {
                if (!fill) return;
                paint.setStyle(CK.PaintStyle.Fill);
                paint.setColor(colorOf(CK, fill));
                canvas.drawRRect(outline, paint);
              },
            };
          }
          case "text": {
            const { color, fontSize, lineHeight, align, autoWidth } = node;
            const key = JSON.stringify([fonts.runsOf(node), color, fontSize, lineHeight, align, autoWidth || width]);
            const paragraph = kept.get(key) ?? paragraphs.get(key) ?? layOut(engine, node, width, colorOf(CK, color));
            kept.set(key, paragraph);
            return {
              reach: {
                x: x - fontSize,
                y: y - fontSize,
                width: Math.max(width, paragraph.getLongestLine()) + fontSize * 2,
                height: paragraph.getHeight() + fontSize * 2,
              },
              draw: (canvas) => canvas.drawParagraph(paragraph, x, y),
            };
          }
          case "image":
            return {
              reach: node,
              draw: (canvas) => {
                paint.setStyle(CK.PaintStyle.Fill);
                paint.setColor(CK.Color(226, 230, 235));
                canvas.drawRect(rect, paint);
                paint.setStyle(CK.PaintStyle.Stroke);
                paint.setStrokeWidth(1);
                paint.setColor(CK.Color(150, 160, 170));
                canvas.drawLine(x, y, x + width, y + height, paint);
                canvas.drawLine(x, y + height, x + width, y, paint);
              },
            };
        }
      };
      marks = nodes.map(markOf);
      for (const [key, paragraph] of paragraphs) if (!kept.has(key)) paragraph.delete();
      paragraphs = kept;
      return around(marks.map((mark) => mark.reach));
    },

    draw(canvas: Canvas, paper: InputColor, view: { x: number; y: number }, scale: number, pixels: { width: number; height: number }) {
      canvas.save();
      canvas.clear(paper);
      canvas.scale(scale, scale);
      canvas.translate(-view.x, -view.y);
      drawVisible(canvas, marks, { ...view, width: pixels.width / scale, height: pixels.height / scale });
      canvas.restore();
    },

    delete() {
      for (const paragraph of paragraphs.values()) paragraph.delete();
      paint.delete();
    },
  };
}
