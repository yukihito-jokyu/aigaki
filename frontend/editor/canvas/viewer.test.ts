import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Element, Snapshot } from "../../render/document.ts";
import { createPictures } from "../../render/images.ts";
import { createEngine, createPainter } from "../../render/painter.ts";
import { drawPixels } from "../../render/pixels.ts";
import { around, type Rect } from "../../render/scene.ts";
import { toDocument, type View } from "./view.ts";
import { createViewer } from "./viewer.ts";

const SIZE = { width: 1000, height: 800 };

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => items.delete(key),
    setItem: (key, value) => items.set(key, value),
  };
}

const rectangle = (x: number, y: number, width: number, height: number): Element => ({
  x,
  y,
  width,
  height,
  hidden: false,
  children: null,
  rectangle: { cornerRadius: { direct: 0 } },
});

const file = (id: string, pages: string[]): Snapshot => ({
  revision: 7,
  document: {
    id,
    name: "",
    mode: "light",
    pages: pages.map((id) => ({ id, name: "", mode: "", children: ["left", "right"] })),
    elements: { left: rectangle(-1000, 0, 100, 100), right: rectangle(900, 700, 100, 100) },
    components: {},
    colors: {},
    numbers: {},
  },
});

const show = (viewer: ReturnType<typeof createViewer>, snapshot: Snapshot) => viewer.show(snapshot, snapshot.document.pages![0]);

function open(storage: Storage, snapshot: Snapshot) {
  const viewer = createViewer(storage, around, () => {});
  viewer.resize(SIZE);
  show(viewer, snapshot);
  return viewer;
}

const near = (actual: View | undefined, expected: View) => {
  assert.ok(actual);
  for (const key of ["x", "y", "zoom"] as const) {
    assert.ok(Math.abs(actual[key] - expected[key]) < 1e-9, `${key}: ${actual[key]} ≠ ${expected[key]}`);
  }
};

test("倍率 50% で画面上を 10 ポイント動かすと、文書上で 20 単位動く", () => {
  const viewer = open(memory(), file("a", ["page"]));
  viewer.actualSize();
  viewer.zoomBy(0.5, { x: 0, y: 0 });
  const before = viewer.view()!;
  assert.equal(before.zoom, 0.5);

  viewer.pan(10, -10);

  near(viewer.view(), { x: before.x + 20, y: before.y - 20, zoom: 0.5 });
});

test("描画先を作り直しても、動かしていないページは、内容が変わっていても、同じ倍率と位置で出す。ほかのページでは使わない", () => {
  const storage = memory();
  const first = open(storage, file("a", ["page"]));
  const before = first.view()!;
  const changed = file("a", ["page"]);
  changed.document.elements!.right = rectangle(5000, 700, 100, 100);
  const again = (snapshot: Snapshot) => {
    const viewer = createViewer(storage, around, () => {}, first.kept());
    viewer.resize({ width: 500, height: 400 });
    show(viewer, snapshot);
    return viewer;
  };

  assert.deepEqual(again(changed).view(), before);
  for (const other of [file("a", ["other"]), file("b", ["page"])]) assert.notDeepEqual(again(other).view(), before);
  const moved = again(file("a", ["other", "page"]));
  moved.show(changed, changed.document.pages![0]);
  assert.notDeepEqual(moved.view(), before, "ほかのページを出した後に開いたページでは、覚えた倍率と位置を使う");
  assert.equal(createViewer(storage, around, () => {}).kept(), undefined);
});

test("ピンチの中心にある文書の点は、拡大縮小しても動かない", () => {
  const viewer = open(memory(), file("a", ["page"]));
  viewer.actualSize();
  const before = viewer.view()!;

  viewer.zoomBy(4, { x: 300, y: 200 });

  near(viewer.view(), { x: before.x + 300 - 75, y: before.y + 200 - 50, zoom: 4 });
});

test("倍率は 1% から 6400% に収まり、限度を超えても位置は動かない", () => {
  const viewer = open(memory(), file("a", ["page"]));
  viewer.zoomBy(1e9, { x: 300, y: 200 });
  const largest = viewer.view()!;
  assert.equal(largest.zoom, 64);
  viewer.zoomBy(2, { x: 300, y: 200 });
  near(viewer.view(), largest);

  viewer.zoomBy(1e-9, { x: 300, y: 200 });
  assert.equal(viewer.view()?.zoom, 0.01);
});

test("等倍は、画面の中央に見えている点を保って 100% にする", () => {
  const viewer = open(memory(), file("a", ["page"]));
  viewer.zoomBy(0.5, { x: 0, y: 0 });
  const { x, y, zoom } = viewer.view()!;

  viewer.actualSize();

  near(viewer.view(), { x: x + 500 / zoom - 500, y: y + 400 / zoom - 400, zoom: 1 });
});

test("記録がなければ全体を表示し、動かした後も全体に戻せる", () => {
  const viewer = open(memory(), file("a", ["page"]));
  const all = { x: -1000 - 48 / 0.452, y: 400 - 400 / 0.452, zoom: 0.452 };
  near(viewer.view(), all);

  viewer.pan(5000, 5000);
  viewer.zoomBy(10, { x: 0, y: 0 });
  viewer.fit();

  near(viewer.view(), all);
});

test("最初の表示と全体表示は、枠からはみ出した文字も収め、フレームで切り取られた文字は数えない", async () => {
  const CK = await CanvasKitInit();
  const font = readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"));
  const engine = createEngine(CK, new Uint8Array(font).buffer, async () => undefined);
  const painter = createPainter(engine, createPictures(engine.decode));
  const lines = (count: number) => ({
    text: Array(count).fill("国").join("\n"),
    role: "",
    color: { direct: { r: 0, g: 0, b: 0, a: 255 } },
    fontSize: { direct: 20 },
  });
  const snapshot = file("a", ["page"]);
  snapshot.document.pages![0].children = ["long", "frame"];
  snapshot.document.elements = {
    long: { ...rectangle(0, 0, 200, 20), rectangle: null, text: lines(40) },
    frame: { ...rectangle(300, 0, 200, 300), rectangle: null, frame: { mode: "" }, children: ["clipped"] },
    clipped: { ...rectangle(0, 0, 200, 20), rectangle: null, text: lines(200) },
  };
  const viewer = createViewer(memory(), painter.show, () => {});
  viewer.resize(SIZE);
  show(viewer, snapshot);

  const lowestInk = () => {
    const view = viewer.view()!;
    const pixels = drawPixels(CK, SIZE, (canvas) => painter.draw(canvas, CK.WHITE, view, view.zoom, SIZE));
    return Math.floor(pixels.findLastIndex((value, i) => i % 4 === 0 && value < 128) / 4 / SIZE.width);
  };
  const first = lowestInk();
  assert.ok(first > 700 && first < 760, `最後の行の下端は ${first}`);

  viewer.actualSize();
  viewer.fit();
  assert.equal(lowestInk(), first);
});

test("小さい内容と空のページは、100% より大きくせずに中央に置く", () => {
  const small = file("a", ["page"]);
  small.document.pages![0].children = ["right"];
  near(open(memory(), small).view(), { x: 450, y: 350, zoom: 1 });

  small.document.pages![0].children = null;
  near(open(memory(), small).view(), { x: -500, y: -400, zoom: 1 });
});

test("キーでの拡大縮小は、切りのよい倍率を 1 つずつ通り、カーソルの下にある文書の点を動かさない", () => {
  const viewer = open(memory(), file("a", ["page"]));
  const { x, y, zoom } = viewer.view()!;
  assert.equal(zoom, 0.452);
  const at = { x: 300, y: 200 };
  const point = { x: x + 300 / zoom, y: y + 200 / zoom };
  const passed = (["zoomIn", "zoomIn", "zoomIn", "zoomIn", "zoomIn", "zoomOut", "zoomOut", "zoomOut", "zoomOut"] as const).map((direction) => {
    viewer.zoomStep(direction, at);
    const view = viewer.view()!;
    near(view, { x: point.x - 300 / view.zoom, y: point.y - 200 / view.zoom, zoom: view.zoom });
    return view.zoom;
  });
  assert.deepEqual(passed, [1 / 2, 1 / 1.5, 1, 1.5, 2, 1.5, 1, 1 / 1.5, 1 / 2]);
});

test("カーソルがキャンバスの外にあるときは、表示の中央を動かさずに拡大縮小する", () => {
  const viewer = open(memory(), file("a", ["page"]));
  viewer.actualSize();
  const { x, y } = viewer.view()!;

  viewer.zoomStep("zoomIn");
  viewer.zoomStep("zoomIn");
  near(viewer.view(), { x: x + 250, y: y + 200, zoom: 2 });

  for (let i = 0; i < 4; i++) viewer.zoomStep("zoomOut");
  near(viewer.view(), { x: x - 500, y: y - 400, zoom: 0.5 });
});

test("キーでの拡大縮小は、決めた倍率をすべて通って 1% と 6400% で止まり、位置は動かない", () => {
  const viewer = open(memory(), file("a", ["page"]));
  const larger = [1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48];
  const passes = [
    ["zoomIn", [...larger, 64]],
    ["zoomOut", [...larger.map((step) => 1 / step), 0.01]],
  ] as const;
  for (const [direction, zooms] of passes) {
    viewer.actualSize();
    for (const zoom of zooms) {
      viewer.zoomStep(direction, { x: 300, y: 200 });
      assert.equal(viewer.view()!.zoom, zoom);
    }
    const last = viewer.view()!;

    viewer.zoomStep(direction, { x: 300, y: 200 });
    near(viewer.view(), last);
  }
});

test("倍率と位置を変えても、文書と変更番号は変わらない", () => {
  const snapshot = file("a", ["page"]);
  const viewer = open(memory(), snapshot);

  viewer.pan(10, 10);
  viewer.zoomBy(2, { x: 1, y: 1 });
  viewer.zoomStep("zoomIn", { x: 1, y: 1 });
  viewer.zoomStep("zoomOut");
  viewer.actualSize();
  viewer.fit();

  assert.deepEqual(snapshot, file("a", ["page"]));
});

test("開き直すと、ファイルとページごとの倍率と位置に戻る", () => {
  const storage = memory();
  const views = [
    ["a", ["p1", "p2"], 1],
    ["a", ["p2", "p1"], 2],
    ["b", ["p1"], 3],
  ].map(([id, pages, step]) => {
    const snapshot = file(id as string, pages as string[]);
    const viewer = open(storage, snapshot);
    viewer.zoomBy(1 + (step as number), { x: 10, y: 20 });
    viewer.pan((step as number) * 100, 5);
    return { snapshot, view: viewer.view()! };
  });

  for (const { snapshot, view } of views) assert.deepEqual(open(storage, snapshot).view(), view);
});

test("別名保存のようにページの識別子が同じファイルへ変わっても、そのファイルの倍率と位置に切り替わる", () => {
  const storage = memory();
  const viewer = open(storage, file("元", ["page"]));
  const whole = viewer.view();
  viewer.pan(100, 0);
  const moved = viewer.view();

  show(viewer, file("別名", ["page"]));
  assert.deepEqual(viewer.view(), whole);
  show(viewer, file("元", ["page"]));
  assert.deepEqual(viewer.view(), moved);
});

test("表示するページが変わると、そのページの倍率と位置に切り替わる", () => {
  const storage = memory();
  const viewer = open(storage, file("a", ["p1", "p2"]));
  viewer.pan(100, 0);
  const first = viewer.view();
  show(viewer, file("a", ["p1", "p2"]));
  assert.equal(viewer.view(), first, "同じページの新しい版では動かない");

  show(viewer, file("a", ["p2", "p1"]));
  assert.notDeepEqual(viewer.view(), first);
  show(viewer, file("a", ["p1", "p2"]));
  assert.deepEqual(viewer.view(), first);
});

test("選んだページの要素だけを描き、倍率と位置もそのページのものにする", () => {
  const drawn: number[][] = [];
  const viewer = createViewer(memory(), (nodes) => (drawn.push(nodes.map(({ x }) => x)), around(nodes)), () => {});
  const snapshot = file("a", ["p1", "p2"]);
  const [first, second] = snapshot.document.pages!;
  first!.children = ["left"];
  second!.children = ["right"];
  viewer.resize(SIZE);

  viewer.show(snapshot, first);
  viewer.pan(100, 0);
  const moved = viewer.view();
  viewer.show(snapshot, second);
  const other = viewer.view();
  viewer.show(snapshot, first);

  assert.deepEqual(drawn, [[-1000], [900], [-1000]]);
  near(other, { x: 450, y: 350, zoom: 1 });
  assert.deepEqual(viewer.view(), moved);
});

test("倍率と位置を記録できなくても、動かした画面を描き直す", () => {
  const full = {
    ...memory(),
    setItem: () => {
      throw new Error("記録できない");
    },
  };
  const drawn: View[] = [];
  const viewer = createViewer(full, around, (view) => drawn.push(view));
  viewer.resize(SIZE);
  show(viewer, file("a", ["page"]));
  const before = viewer.view()!;

  viewer.pan(10, 0);

  assert.equal(drawn.length, 2);
  near(drawn[1], { ...before, x: before.x + 10 / before.zoom });
});

test("壊れた記録は使わず、全体を表示する", () => {
  const storage = memory();
  const viewer = open(storage, file("a", ["page"]));
  const all = viewer.view()!;
  viewer.pan(100, 0);
  const key = storage.key(0)!;

  for (const broken of ["", "{", "null", "[]", `{"x":0,"y":0,"zoom":0}`, `{"x":0,"y":"0","zoom":1}`]) {
    storage.setItem(key, broken);
    near(open(storage, file("a", ["page"])).view(), all);
  }
});

test("画面で押した所は、表示中の倍率と位置を通して文書の点になる", () => {
  assert.deepEqual(toDocument({ x: -100, y: 50, zoom: 0.5 }, { x: 30, y: 40 }), { x: -40, y: 130 });
});

test("表示を動かして要素の全体を出すときは、倍率を変えず、端から 40、下だけは倍率のボタンの上まで 96 か、空けられる分だけ空ける。全体が見えていれば動かさず、画面より大きければ左上を出す", () => {
  const viewer = open(memory(), file("a", ["page"]));
  viewer.actualSize();
  viewer.zoomBy(2, { x: 0, y: 0 });
  const { x, y } = viewer.view()!;
  const at = (x: number, y: number, width = 80, height = 40) => ({ x, y, width, height });
  const cases: [string, Rect, number, number][] = [
    ["ちょうど全体が見えている", at(0, 0, 500, 400), 0, 0],
    ["端の近くで、全体が見えている", at(415, 312), 0, 0],
    ["右が切れている", at(450, 100), 50, 0],
    ["左が切れている", at(-30, 100), -50, 0],
    ["下が切れている", at(100, 390), 0, 78],
    ["下の端は見えているが、大きさの表示が倍率のボタンに隠れる", at(100, 313), 0, 1],
    ["上が切れている", at(100, -10), 0, -30],
    ["右下の、離れた所にある", at(900, 700), 500, 388],
    ["両側に 40 は空けられない", at(30, 100, 480), 20, 0],
    ["上下に、40 と 96 は空けられない", at(100, 30, 80, 366), 0, 20],
    ["空けられる分だけ空いて、全体が見えている", at(100, 10, 80, 366), 0, 0],
    ["画面より幅が大きい", at(300, 100, 600), 300, 0],
    ["画面より高さが大きい", at(100, 50, 80, 500), 0, 50],
  ];
  for (const [name, rect, dx, dy] of cases) {
    const back = viewer.view()!;
    viewer.pan((x - back.x) * 2, (y - back.y) * 2);
    viewer.bring({ ...rect, x: x + rect.x, y: y + rect.y });
    assert.doesNotThrow(() => near(viewer.view(), { x: x + dx, y: y + dy, zoom: 2 }), name);
  }
});
