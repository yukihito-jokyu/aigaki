import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit, { type Canvas } from "canvaskit-wasm";
import type { Color } from "./document.ts";
import { createEngine, createPainter, drawVisible, frameMark, type Mark } from "./painter.ts";
import type { Node } from "./scene.ts";

const CK = await CanvasKitInit();
const font = readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"));
const engine = createEngine(CK, new Uint8Array(font).buffer, async () => undefined);

const SIZE = { width: 100, height: 100 };
const PAPER = CK.Color(230, 244, 252);
const red = { r: 255, g: 0, b: 0, a: 255 };
const blue = { r: 0, g: 0, b: 255, a: 255 };

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const rectangle = (at: ReturnType<typeof box>, fill: Color | undefined, radius = 0): Node => ({ ...at, type: "rectangle", fill, radius });
const PLAIN = { font: "", lineHeight: undefined, align: "", autoWidth: false } as const;
const label = (at: ReturnType<typeof box>, text: string): Node => ({ ...at, type: "text", text, color: red, fontSize: 16, ...PLAIN });

function draw(paint: (canvas: Canvas) => void) {
  const surface = CK.MakeSurface(SIZE.width, SIZE.height)!;
  paint(surface.getCanvas());
  const info = { ...SIZE, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, info) as Uint8Array;
  surface.delete();
  return (x: number, y: number) => [...pixels.subarray((y * SIZE.width + x) * 4, (y * SIZE.width + x) * 4 + 3)];
}

function show(nodes: Node[], view = { x: 0, y: 0 }, scale = 1) {
  const painter = createPainter(engine);
  painter.show(nodes);
  const at = draw((canvas) => painter.draw(canvas, PAPER, view, scale, SIZE));
  painter.delete();
  return at;
}

const paper = [230, 244, 252];

function inkedRows(at: ReturnType<typeof draw>) {
  const columns = Array.from({ length: SIZE.width }, (_, x) => x);
  return Array.from({ length: SIZE.height }, (_, y) => y).filter((y) => columns.some((x) => at(x, y)[1] < 100));
}

test("後ろの要素から順に描き、前の要素が上に重なる", () => {
  const at = show([rectangle(box(0, 0, 50, 50), red), rectangle(box(20, 20, 50, 50), blue)]);

  assert.deepEqual([at(10, 10), at(30, 30), at(60, 60), at(90, 90)], [[255, 0, 0], [0, 0, 255], [0, 0, 255], paper]);
});

test("文書の座標は、表示の位置と倍率に合わせて画素になる", () => {
  const at = show([rectangle(box(110, 210, 10, 10), red)], { x: 100, y: 200 }, 4);

  assert.deepEqual([at(38, 60), at(42, 42), at(78, 78), at(82, 60)], [paper, [255, 0, 0], [255, 0, 0], paper]);
});

test("半透明の色、角丸、塗りなしを描き分ける", () => {
  const at = show([
    rectangle(box(0, 0, 40, 40), { r: 0, g: 0, b: 0, a: 51 }),
    rectangle(box(50, 0, 40, 40), red, 20),
    rectangle(box(0, 50, 40, 40), undefined),
  ]);

  assert.deepEqual([at(20, 20), at(51, 1), at(70, 20), at(20, 70)], [[184, 195, 202], paper, [255, 0, 0], paper]);
});

test("文字は指定した幅で折り返す", () => {
  const lowest = (width: number) => inkedRows(show([label(box(0, 0, width, 20), "国国国国")])).at(-1)!;

  assert.ok(lowest(90) < 25, "4 文字が入る幅では 1 行");
  assert.ok(lowest(40) > 30, "2 文字だけ入る幅では 2 行");
});

test("文字は、置いた位置に、色と大きさのとおりに描く", () => {
  const painter = createPainter(engine);
  const look = (color: Color, fontSize: number) => {
    painter.show([{ ...box(0, 40, 90, 20), type: "text", text: "国", color, fontSize, ...PLAIN }]);
    const at = draw((canvas) => painter.draw(canvas, PAPER, { x: 0, y: 0 }, 1, SIZE));
    const rows = inkedRows(at);
    const inked = (channel: number) => rows.some((y) => Array.from({ length: SIZE.width }, (_, x) => at(x, y)).some((c) => c[channel] > 200 && c[2 - channel] < 100));
    return { top: rows[0], height: rows.length, red: inked(0), blue: inked(2) };
  };
  const small = look(red, 16);
  const recolored = look(blue, 16);
  const large = look(blue, 32);
  painter.delete();

  assert.ok(small.top > 40 && small.top < 50, `上端 ${small.top}`);
  assert.deepEqual([small.red, small.blue, recolored.red, recolored.blue], [true, false, false, true], "色だけを変えても描き直す");
  assert.equal(recolored.height, small.height);
  assert.ok(large.height > small.height * 1.7, `大きさだけを変えても描き直す: ${small.height} から ${large.height}`);
});

test("行間、揃え、幅の種類、書体だけが変わっても、文字を描き直す", async (t) => {
  const engine = createEngine(CK, new Uint8Array(font).buffer, async () => new Uint8Array(font).buffer);
  const painter = createPainter(engine);
  const wide = { ...label(box(0, 0, 50, 40), "国国国国国国"), lineHeight: 20 } as Node & { type: "text" };
  const look = (more: Partial<Node & { type: "text" }>) => {
    painter.show([{ ...wide, ...more } as Node]);
    const at = draw((canvas) => painter.draw(canvas, PAPER, { x: 0, y: 0 }, 1, SIZE));
    return Array.from({ length: SIZE.width * SIZE.height }, (_, i) => at(i % SIZE.width, Math.floor(i / SIZE.width))[1]).join();
  };
  const first = look({});
  for (const more of [{ lineHeight: 30 }, { align: "right" }, { autoWidth: true }] as const) {
    assert.notEqual(look(more), first, JSON.stringify(more));
    assert.equal(look({}), first);
  }
  const arrived = { ...wide, font: "Sample" };
  painter.show([arrived]);
  const before = engine.fonts.runsOf(arrived);
  await engine.fonts.prepare([arrived]);
  const make = t.mock.method(CK.ParagraphBuilder, "MakeFromFontProvider");
  painter.show([arrived]);
  assert.notDeepEqual(engine.fonts.runsOf(arrived), before);
  assert.equal(make.mock.callCount(), 1, "書体が届いたら、並べ直す");
  painter.delete();
});

test("文字の中のタブは、空白として描く", () => {
  const drawn = (text: string) => {
    const at = show([label(box(0, 0, 90, 20), text)]);
    return Array.from({ length: SIZE.width * 30 }, (_, i) => at(i % SIZE.width, Math.floor(i / SIZE.width)));
  };

  assert.deepEqual(drawn("A\tB"), drawn("A B"));
});

test("フレームの塗りは、中の要素の後ろに描く", () => {
  const at = show([{ ...box(20, 20, 40, 40), type: "frame", fill: blue, children: [rectangle(box(20, 20, 10, 10), red)] }]);

  assert.deepEqual([at(10, 10), at(25, 25), at(50, 50)], [paper, [255, 0, 0], [0, 0, 255]]);
});

test("フレームの外にはみ出した子は切り取る", () => {
  const at = show([{ ...box(20, 20, 40, 40), type: "frame", children: [rectangle(box(0, 0, 100, 100), red)] }]);

  assert.deepEqual([at(10, 30), at(30, 30), at(70, 30)], [paper, [255, 0, 0], paper]);
});

test("フレームの透明な部分に置いた乗算の要素は、台紙の色と混ざらない", () => {
  const yellow: Mark = {
    reach: box(0, 0, 100, 100),
    draw: (canvas) => {
      const paint = new CK.Paint();
      paint.setColor(CK.Color(255, 200, 0));
      paint.setBlendMode(CK.BlendMode.Multiply);
      canvas.drawRect(CK.LTRBRect(0, 0, 100, 100), paint);
      paint.delete();
    },
  };
  const at = draw((canvas) => {
    canvas.clear(PAPER);
    const inside = frameMark(CK, box(0, 0, 50, 50), undefined, [rectangleMark(box(0, 0, 50, 20)), yellow]);
    drawVisible(canvas, [inside], box(0, 0, 100, 100));
  });

  assert.deepEqual(at(25, 35), [255, 200, 0], "透明な部分");
  assert.deepEqual(at(25, 10), [0, 0, 0], "フレームの中の青い要素とは乗算になる");
});

function rectangleMark(at: ReturnType<typeof box>): Mark {
  return {
    reach: at,
    draw: (canvas) => {
      const paint = new CK.Paint();
      paint.setColor(CK.Color(0, 0, 255));
      canvas.drawRect(CK.XYWHRect(at.x, at.y, at.width, at.height), paint);
      paint.delete();
    },
  };
}

function countCalls(canvas: Canvas) {
  const calls: string[] = [];
  const counted = new Proxy(canvas, {
    get(target, name) {
      const value = Reflect.get(target, name);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        calls.push(String(name));
        return value.apply(target, args);
      };
    },
  });
  return { counted, drawn: () => calls.filter((name) => /^(drawRRect|drawParagraph|saveLayer)$/.test(name)) };
}

test("画面の外の要素とフレームは描かない", () => {
  const painter = createPainter(engine);
  painter.show([
    rectangle(box(0, 0, 10, 10), red),
    rectangle(box(200, 0, 10, 10), red),
    label(box(0, 300, 50, 20), "外"),
    { ...box(0, 200, 50, 50), type: "frame", children: [rectangle(box(0, 0, 10, 10), red)] },
    { ...box(50, 50, 100, 50), type: "frame", children: [rectangle(box(60, 60, 10, 10), red), rectangle(box(120, 60, 10, 10), red)] },
  ]);
  let drawn: string[] = [];
  draw((canvas) => {
    const { counted, drawn: names } = countCalls(canvas);
    painter.draw(counted, PAPER, { x: 0, y: 0 }, 1, SIZE);
    drawn = names();
  });
  painter.delete();

  assert.deepEqual(drawn, ["drawRRect", "saveLayer", "drawRRect"]);
});

test("要素の枠からはみ出した文字は、枠が画面の外でも描く", () => {
  const at = show([label(box(0, -30, 20, 10), "国国国国")]);

  assert.notDeepEqual(inkedRows(at), [], "枠は画面の上の外にあるが、2 行目からは画面に入る");
});

test("文字の並びは、変わった要素だけ作り直し、使わなくなったものを解放する", (t) => {
  const make = t.mock.method(CK.ParagraphBuilder, "MakeFromFontProvider");
  const built = () => make.mock.callCount();
  const painter = createPainter(engine);
  const texts = Array.from({ length: 50 }, (_, i) => label(box(0, i * 20, 90, 20), `文字 ${i}`));
  painter.show(texts);
  assert.equal(built(), 50);

  painter.show(texts.map((node, i) => (i === 7 ? { ...node, text: "変更" } : { ...node, x: node.x + 30 })));
  assert.equal(built(), 51);

  painter.show(texts);
  assert.equal(built(), 52, "使わなくなった「文字 7」は解放済みなので、もう一度作る");
  painter.delete();
});
