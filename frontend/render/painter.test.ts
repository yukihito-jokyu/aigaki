import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit, { type Canvas } from "canvaskit-wasm";
import type { Color } from "./document.ts";
import { createPictures } from "./images.ts";
import { createEngine, createPainter, drawVisible, frameMark, type Mark } from "./painter.ts";
import { drawPixels } from "./pixels.ts";
import { cornersOf, endsOf, type Look, type Node } from "./scene.ts";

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
  const pixels = drawPixels(CK, SIZE, paint);
  return (x: number, y: number) => [...pixels.subarray((y * SIZE.width + x) * 4, (y * SIZE.width + x) * 4 + 3)];
}

function show(nodes: Node[], view = { x: 0, y: 0 }, scale = 1) {
  const painter = createPainter(engine, createPictures(engine.decode));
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

const inkedColumns = (at: ReturnType<typeof draw>) =>
  Array.from({ length: SIZE.width }, (_, x) => x).filter((x) => Array.from({ length: SIZE.height }, (_, y) => at(x, y)[1]).some((green) => green! < 200));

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

const plain: Look = { opacity: 100 };
const shapes = (at: ReturnType<typeof box>, look: Look): { [kind: string]: Node } => ({
  長方形: { ...at, id: "a", locked: false, type: "rectangle", radius: 0, ...look },
  楕円: { ...at, id: "a", locked: false, type: "ellipse", ...look },
  多角形: { ...at, id: "a", locked: false, type: "polygon", corners: cornersOf(at, 4), ...look },
  パス: { ...at, id: "a", locked: false, type: "path", points: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ x: at.x + x! * at.width, y: at.y + y! * at.height, smooth: false })), closed: true, ...look },
});
const line = (at: ReturnType<typeof box>, rising: boolean, width: number, opacity = 100): Node => ({
  ...at,
  id: "a",
  locked: false,
  type: "line",
  ends: endsOf(at, rising),
  stroke: { color: blue, width },
  opacity,
});
const [RED, BLUE] = [[255, 0, 0], [0, 0, 255]];

test("長方形、楕円、多角形は、塗りを輪郭の内側だけに描く", () => {
  const inside = Object.entries(shapes(box(20, 20, 60, 30), { ...plain, fill: red })).map(([kind, node]) => {
    const at = show([node]);
    return [kind, at(50, 35)[1] === 0, at(30, 26)[1] === 0, at(22, 22)[1] === 0];
  });

  assert.deepEqual(inside, [
    ["長方形", true, true, true],
    ["楕円", true, true, false],
    ["多角形", true, false, false],
    ["パス", true, true, true],
  ]);
});

test("パスは、直線と曲線をつないで描き、閉じていなければ、最後の点と最初の点を結ばない", () => {
  const points = [{ x: 20, y: 20, before: { x: 20, y: 66 }, smooth: false }, { x: 80, y: 20, after: { x: 80, y: 66 }, smooth: false }, { x: 50, y: 80, before: { x: 74, y: 80 }, after: { x: 26, y: 80 }, smooth: true }];
  const drawn = (closed: boolean) => show([{ ...box(20, 20, 60, 60), id: "a", locked: false, type: "path", points, closed, fill: red, stroke: { color: blue, width: 6 }, opacity: 100 }]);
  const [straight, right, left, first, corner, inside, across] = [[50, 20], [73, 67], [26, 67], [17, 17], [76, 78], [50, 50], [36, 50]] as const;
  const seen = (at: ReturnType<typeof draw>) => [straight, right, left, first, corner, inside, across].map(([x, y]) => at(x, y));
  assert.deepEqual(seen(drawn(true)), [BLUE, BLUE, BLUE, BLUE, paper, RED, RED]);
  assert.deepEqual(seen(drawn(false)), [BLUE, BLUE, paper, paper, paper, RED, RED]);
});

test("合わせた形は、すべての輪郭を 1 つの形として塗り、逆回りの輪郭の内側を穴にする。線は、穴のふちにも描く", () => {
  const square = (from: number, to: number) => [[from, from], [to, from], [to, to], [from, to]].map(([x, y]) => ({ x: x!, y: y!, smooth: false }));
  const drawn = (hole: ReturnType<typeof square>, more: Partial<Look>) =>
    show([{ ...box(10, 10, 80, 80), id: "a", locked: false, type: "combined", contours: [square(10, 90), hole].map((points) => ({ points, closed: true })), opacity: 100, ...more }]);
  const places = (at: ReturnType<typeof draw>) => [at(20, 50), at(50, 50), at(28, 50), at(80, 50), at(5, 50)];
  assert.deepEqual(places(drawn(square(30, 70).reverse(), { fill: red })), [RED, paper, RED, RED, paper]);
  assert.deepEqual(places(drawn(square(30, 70), { fill: red })), [RED, RED, RED, RED, paper], "同じ回り");
  assert.deepEqual(places(drawn(square(30, 70).reverse(), { fill: red, stroke: { color: blue, width: 6 } })), [RED, paper, BLUE, RED, paper], "線");
});

test("多角形は、最初の角を上に置き、枠いっぱいに描く", () => {
  const corners = cornersOf(box(10, 20, 80, 40), 5).map(({ x, y }) => [Math.round(x), Math.round(y)]);
  assert.deepEqual(corners, [[50, 20], [90, 35], [75, 60], [25, 60], [10, 35]]);
  for (const sides of [3, 4, 7, 60]) {
    const all = cornersOf(box(10, 20, 80, 40), sides);
    const [xs, ys] = [all.map((at) => at.x), all.map((at) => at.y)];
    assert.deepEqual([all.length, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [sides, 10, 90, 20, 60], `${sides} 個の角`);
  }
});

test("線は、輪郭の内側と外側に、半分ずつ描く", () => {
  for (const [kind, node] of Object.entries(shapes(box(20, 20, 60, 60), { ...plain, fill: red, stroke: { color: blue, width: 10 } }))) {
    const at = show([node]);
    const middle = kind === "多角形" ? [[50, 23], [50, 17], [50, 30], [50, 10]] : [[50, 23], [50, 17], [50, 27], [50, 13]];
    assert.deepEqual(middle.map(([x, y]) => at(x!, y!)), [BLUE, BLUE, RED, paper], kind);
  }
});

test("太さ 0 の線は描かない", () => {
  for (const [kind, node] of Object.entries({ ...shapes(box(20, 20, 60, 60), { ...plain, stroke: { color: blue, width: 0 } }), 直線: line(box(20, 50, 60, 0), false, 0) })) {
    assert.deepEqual(inkedColumns(show([node])), [], kind);
  }
});

test("直線は、右下がり、右上がり、水平、垂直のどれも、両端を結ぶ", () => {
  for (const [name, node, inked, blank] of [
    ["右下がり", line(box(20, 20, 60, 60), false, 6), [[25, 25], [50, 50], [75, 75]], [[25, 75], [75, 25], [15, 15], [85, 85]]],
    ["右上がり", line(box(20, 20, 60, 60), true, 6), [[25, 75], [50, 50], [75, 25]], [[25, 25], [75, 75]]],
    ["水平", line(box(20, 50, 60, 0), false, 6), [[21, 48], [78, 51]], [[50, 45], [50, 54], [17, 50], [82, 50]]],
    ["垂直", line(box(50, 20, 0, 60), true, 6), [[48, 21], [51, 78]], [[45, 50], [54, 50], [50, 17], [50, 82]]],
  ] as const) {
    const at = show([node]);
    assert.deepEqual([inked.map(([x, y]) => at(x, y)), blank.map(([x, y]) => at(x, y))], [inked.map(() => BLUE), blank.map(() => paper)], name);
  }
});

test("鋭すぎる角は切り落とし、それより開いた角はとがらせる", () => {
  const tip = (width: number) => {
    const at = box(50 - width / 2, 40, width, 50);
    return show([{ ...at, ...plain, id: "a", locked: false, type: "polygon", corners: cornersOf(at, 3), stroke: { color: blue, width: 10 } }]);
  };
  assert.deepEqual([tip(60)(50, 33), tip(20)(50, 33), tip(20)(50, 41)], [BLUE, paper, BLUE]);
});

test("細い線は、縮小しても、不透明度のとおりの濃さになる", () => {
  const ink = (opacity: number, y: number, scale: number) => {
    const at = show([line(box(0, y, 2000, 0), false, 1, opacity)], undefined, scale);
    return Array.from({ length: SIZE.height }, (_, row) => paper[0]! - at(50, row)[0]!).reduce((sum, value) => sum + value, 0);
  };
  for (const scale of [0.1, 0.5, 1]) {
    for (let y = 40; y < 60; y++) {
      const rate = (ink(50, y, scale) * 2) / ink(100, y, scale);
      assert.ok(Math.abs(rate - 1) < 0.1, `倍率 ${scale}、位置 ${y} で ${rate.toFixed(2)} 倍`);
    }
  }
});

test("不透明度は、塗りと線をまとめて薄くする", () => {
  const mixed = (color: number[]) => color.map((value, i) => Math.round((value + paper[i]!) / 2));
  const near = (got: number[], want: number[], message: string) =>
    assert.ok(got.every((value, i) => Math.abs(value - want[i]!) <= 2), `${message}: ${got} が ${want} から遠い`);
  for (const [kind, node] of Object.entries(shapes(box(20, 20, 60, 60), { fill: red, stroke: { color: blue, width: 10 }, opacity: 50 }))) {
    const at = show([node]);
    near(at(50, 50), mixed(RED), `${kind}の塗り`);
    near(at(50, 23), mixed(BLUE), `${kind}の、塗りに重なる線`);
    near(at(50, 17), mixed(BLUE), `${kind}の、外側の線`);
  }
  near(show([line(box(20, 50, 60, 0), false, 10, 50)])(50, 50), mixed(BLUE), "直線");
  for (const [kind, node] of Object.entries(shapes(box(20, 20, 60, 60), { fill: red, opacity: 0 }))) assert.deepEqual(show([node])(50, 50), paper, `見えない${kind}`);
});

test("枠の外にはみ出した線は、枠が画面の外でも描く", () => {
  const look = { ...plain, stroke: { color: blue, width: 20 } };
  for (const [kind, node] of Object.entries({ ...shapes(box(20, -65, 60, 60), look), 直線: line(box(20, -5, 60, 0), false, 20) })) {
    assert.deepEqual(show([node])(50, 1), BLUE, kind);
  }
  const at = box(20, 112, 60, 60);
  assert.deepEqual(show([{ ...at, id: "a", locked: false, type: "polygon", corners: cornersOf(at, 3), ...look }])(50, 97), BLUE, "とがった角");
});

test("線のある、幅も高さも 0 の多角形、パス、合わせた形があっても、絵の範囲を原点まで広げない", () => {
  const painter = createPainter(engine, createPictures(engine.decode));
  const [at, look] = [box(500, 400, 0, 0), { ...plain, stroke: { color: blue, width: 4 } }];
  const { 多角形, パス } = shapes(at, look);
  const contours = [{ points: [0, 1, 2].map(() => ({ x: 500, y: 400, smooth: false })), closed: true }];
  const combined: Node = { ...at, id: "a", locked: false, type: "combined", contours, ...look };
  for (const [kind, node] of Object.entries({ 多角形, パス, 合わせた形: combined })) assert.deepEqual(painter.show([node!]), box(498, 398, 4, 4), kind);
  painter.delete();
});

test("多角形の輪郭は、描き直したときと使い終わったときに解放する", (t) => {
  const made = t.mock.method(CK.PathBuilder.prototype, "detachAndDelete");
  const painter = createPainter(engine, createPictures(engine.decode));
  const show = () => painter.show([shapes(box(0, 0, 10, 10), plain)["多角形"]!]);
  const freed = () => made.mock.calls.map(({ result }) => result!.isDeleted());
  show();
  show();
  assert.deepEqual(freed(), [true, false]);
  painter.delete();
  assert.deepEqual(freed(), [true, true]);
});

test("文字は指定した幅で折り返す", () => {
  const lowest = (width: number) => inkedRows(show([label(box(0, 0, width, 20), "国国国国")])).at(-1)!;

  assert.ok(lowest(90) < 25, "4 文字が入る幅では 1 行");
  assert.ok(lowest(40) > 30, "2 文字だけ入る幅では 2 行");
});

test("文字は、置いた位置に、色と大きさのとおりに描く", () => {
  const painter = createPainter(engine, createPictures(engine.decode));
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
  const painter = createPainter(engine, createPictures(engine.decode));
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
  const painter = createPainter(engine, createPictures(engine.decode));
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
  const painter = createPainter(engine, createPictures(engine.decode));
  const texts = Array.from({ length: 50 }, (_, i) => label(box(0, i * 20, 90, 20), `文字 ${i}`));
  painter.show(texts);
  assert.equal(built(), 50);

  painter.show(texts.map((node, i) => (i === 7 ? { ...node, text: "変更" } : { ...node, x: node.x + 30 })));
  assert.equal(built(), 51);

  painter.show(texts);
  assert.equal(built(), 52, "使わなくなった「文字 7」は解放済みなので、もう一度作る");
  painter.delete();
});

test("画像は、届くまで灰色の枠を描き、届いたら要素の大きさに合わせて描く", async () => {
  const sizes: object[] = [];
  const pictures = createPictures(async (_, size) => {
    sizes.push(size);
    const pixels = Array.from({ length: size.width * size.height }, (_, i) => (i % size.width < size.width / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const info = { ...size, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
    return CK.MakeImage(info, new Uint8Array(pixels.flat()), size.width * 4)!;
  });
  const painter = createPainter(engine, pictures);
  painter.show([{ ...box(10, 20, 20, 10), id: "", locked: false, type: "image", picture: { source: "photo", width: 80, height: 40 } }]);
  const drawn = () => {
    const at = draw((canvas) => painter.draw(canvas, PAPER, { x: 0, y: 0 }, 2, SIZE));
    return [at(24, 50), at(56, 50), at(16, 50), at(64, 50), at(40, 36), at(40, 64)];
  };
  const [red, blue, gray] = [[255, 0, 0], [0, 0, 255], [226, 230, 235]];

  assert.deepEqual(drawn(), [gray, gray, paper, paper, paper, paper]);
  assert.equal(await pictures.load(), true);
  assert.deepEqual(drawn(), [red, blue, paper, paper, paper, paper]);
  assert.deepEqual(sizes, [{ width: 40, height: 20 }]);
  pictures.delete();
  painter.delete();
});
