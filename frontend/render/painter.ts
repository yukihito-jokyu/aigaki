import type { Canvas, CanvasKit, Image, InputColor, Paragraph, Path, TypefaceFontProvider } from "canvaskit-wasm";
import type { Color } from "./document.ts";
import { type Decode, decodeWith, type Pictures } from "./images.ts";
import { around, grown, type Look, MITER_LIMIT, type Node, type Rect } from "./scene.ts";

export type Engine = { CK: CanvasKit; fonts: TypefaceFontProvider; decode: Decode };

export type Mark = { reach: Rect; draw: (canvas: Canvas, visible: Rect) => void };

const FONT = "Noto Sans JP";

export function createEngine(CK: CanvasKit, font: ArrayBuffer, decode = decodeWith(CK)): Engine {
  const fonts = CK.TypefaceFontProvider.Make();
  fonts.registerFont(font, FONT);
  return { CK, fonts, decode };
}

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

export function createPainter({ CK, fonts }: Engine, pictures: Pictures) {
  const paint = new CK.Paint();
  paint.setAntiAlias(true);
  paint.setStrokeMiter(MITER_LIMIT);
  let paragraphs = new Map<string, Paragraph>();
  let paths: Path[] = [];
  let marks: Mark[] = [];
  let shown = 1;

  const layOut = (text: string, color: Color, fontSize: number, width: number) => {
    const style = new CK.ParagraphStyle({
      textStyle: { color: colorOf(CK, color), fontFamilies: [FONT], fontSize },
      replaceTabCharacters: true,
    });
    const builder = CK.ParagraphBuilder.MakeFromFontProvider(style, fonts);
    builder.addText(text);
    const paragraph = builder.build();
    builder.delete();
    paragraph.layout(width);
    return paragraph;
  };

  const drawPicture = (canvas: Canvas, image: Image, rect: Float32Array) => {
    const whole = CK.XYWHRect(0, 0, image.width(), image.height());
    canvas.drawImageRectOptions(image, whole, rect, CK.FilterMode.Linear, CK.MipmapMode.Linear);
  };

  const shape = ({ fill, stroke, opacity }: Look, reach: Rect, trace: (canvas: Canvas) => void): Mark => ({
    reach,
    draw: (canvas) => {
      const faded = opacity < 100;
      if (faded) {
        paint.setColor(CK.Color(0, 0, 0, opacity / 100));
        const pixel = 1 / canvas.getTotalMatrix()[0]!;
        canvas.saveLayer(paint, CK.XYWHRect(reach.x - pixel, reach.y - pixel, reach.width + pixel * 2, reach.height + pixel * 2));
      }
      if (fill) {
        paint.setStyle(CK.PaintStyle.Fill);
        paint.setColor(colorOf(CK, fill));
        trace(canvas);
      }
      if (stroke && stroke.width > 0) {
        paint.setStyle(CK.PaintStyle.Stroke);
        paint.setStrokeWidth(stroke.width);
        paint.setColor(colorOf(CK, stroke.color));
        trace(canvas);
      }
      if (faded) canvas.restore();
    },
  });

  const strokedReach = (path: Path, width: number): Rect | undefined => {
    const outline = path.makeStroked({ width, miter_limit: MITER_LIMIT, join: CK.StrokeJoin.Miter, cap: CK.StrokeCap.Butt });
    if (!outline) return undefined;
    const [left, top, right, bottom] = outline.getBounds();
    outline.delete();
    return { x: left!, y: top!, width: right! - left!, height: bottom! - top! };
  };

  return {
    show(nodes: Node[]): Rect | undefined {
      const kept = new Map<string, Paragraph>();
      const old = paths;
      paths = [];
      const markOf = (node: Node): Mark => {
        const { x, y, width, height } = node;
        const rect = CK.XYWHRect(x, y, width, height);
        switch (node.type) {
          case "frame":
            return frameMark(CK, { x, y, width, height }, node.fill, node.children.map(markOf));
          case "rectangle": {
            const outline = CK.RRectXY(rect, node.radius, node.radius);
            return shape(node, grown(node, node.stroke), (canvas) => canvas.drawRRect(outline, paint));
          }
          case "ellipse":
            return shape(node, grown(node, node.stroke), (canvas) => canvas.drawOval(rect, paint));
          case "line": {
            const [from, to] = node.ends;
            return shape(node, grown(node, node.stroke), (canvas) => canvas.drawLine(from.x, from.y, to.x, to.y, paint));
          }
          case "polygon": {
            const path = new CK.PathBuilder().addPolygon(node.corners.flatMap((at) => [at.x, at.y]), true).detachAndDelete();
            paths.push(path);
            const stroked = node.stroke && node.stroke.width > 0 ? strokedReach(path, node.stroke.width) : undefined;
            return shape(node, stroked ?? node, (canvas) => canvas.drawPath(path, paint));
          }
          case "text": {
            const { text, color, fontSize } = node;
            const key = JSON.stringify([text, color, fontSize, width]);
            const paragraph = kept.get(key) ?? paragraphs.get(key) ?? layOut(text, color, fontSize, width);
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
                const { picture } = node;
                const image = pictures.use(picture, shown * Math.max(width / picture.width, height / picture.height));
                if (image) return drawPicture(canvas, image, rect);
                paint.setStyle(CK.PaintStyle.Fill);
                paint.setColor(CK.Color(226, 230, 235));
                canvas.drawRect(rect, paint);
                paint.setStyle(CK.PaintStyle.Stroke);
                paint.setStrokeWidth(1);
                paint.setColor(CK.Color(150, 160, 170));
                canvas.save();
                canvas.clipRect(rect, CK.ClipOp.Intersect, true);
                canvas.drawLine(x, y, x + width, y + height, paint);
                canvas.drawLine(x, y + height, x + width, y, paint);
                canvas.restore();
              },
            };
        }
      };
      marks = nodes.map(markOf);
      for (const [key, paragraph] of paragraphs) if (!kept.has(key)) paragraph.delete();
      paragraphs = kept;
      for (const path of old) path.delete();
      return around(marks.map((mark) => mark.reach));
    },

    draw(canvas: Canvas, paper: InputColor, view: { x: number; y: number }, scale: number, pixels: { width: number; height: number }) {
      shown = scale;
      pictures.begin();
      canvas.save();
      canvas.clear(paper);
      canvas.scale(scale, scale);
      canvas.translate(-view.x, -view.y);
      drawVisible(canvas, marks, { ...view, width: pixels.width / scale, height: pixels.height / scale });
      canvas.restore();
    },

    delete() {
      for (const paragraph of paragraphs.values()) paragraph.delete();
      for (const path of paths) path.delete();
      paint.delete();
    },
  };
}
