import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { type LaidOut, laidOut } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import { shiftsInto } from "../panels/layers.ts";
import { arranged, draggedRects, dragTo, landingOf, newParents, positioned, type Press, pressAt, type Rects, release, snapped, stopsAt, withRects } from "./gestures.ts";
import { color, element, file, layout, rectangle } from "./sample.ts";
import { boxesOf, piecesOf } from "./selection.ts";
import { besideGroup, droppedInstance, withDrawn } from "./shapes.ts";

const engine = createEngine(await CanvasKitInit(), new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer, async () => undefined);

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const boxOf = (document: Contents, id: string) => boxesOf(pieces(document)).get(id)!;
const words = (text = "お知らせ一覧") => element(0, 0, 0, 0, { text: { text, role: "", color: { direct: color(1) }, fontSize: { variable: "size" }, font: "", lineHeight: null, align: "", autoWidth: true } });
const screen = (x: number, width: number, mode: string, children: string[]) => element(x, 0, width, 600, { frame: { mode }, children });
const group = (children: string[]) => element(0, 0, 0, 0, { group: {}, children });
const instance = element(0, 0, 0, 0, { instance: { component: "part", choice: null, texts: null } });

const KINDS: { [name: string]: { [id: string]: Element } } = { 文字: { item: words() }, グループ: { item: group(["inner"]), inner: words() }, 部品: { item: instance } };
const SIZES = { "小さくなる": [32, 14], "大きくなる": [14, 32], "変わらない": [14, 14] } as const;

function sample(elements: { [id: string]: Element }, top: string[], [light, dark]: readonly [number, number]): LaidOut {
  const original = { original: element(2000, 0, 0, 0, { group: {}, children: ["words"] }), words: words() };
  return laidOut(file({ ...original, ...elements }, [...top, "original"], { components: { part: [{ choice: null, root: "original" }] }, numbers: { size: { name: "", light, dark } } }), engine);
}

const after = (document: LaidOut) => (rects: Rects) => laidOut(withRects(document, rects), engine);

type Kept = Map<string, ReturnType<typeof stopsAt>>;

// キャンバスと同じく、合わせる位置は、入る先が変わったときだけ作り直す。
function dragged(document: LaidOut, ids: string[], from: [number, number], to: [number, number], kept: Kept = new Map()) {
  const [shown, measured] = [pieces(document), after(document)];
  const press = dragTo<Press>(pressAt("select", { x: from[0], y: from[1] }, shown, ids, false, undefined, 1), { x: to[0], y: to[1] }, 1);
  const landing = landingOf(press, document, shown)!;
  const key = JSON.stringify(landing);
  if (!kept.has(key)) kept.set(key, stopsAt(press, landing, document, shown, measured));
  const travel = snapped(press, kept.get(key), 1, document);
  const released = release(press, 1, document, shown, measured);
  assert.ok("move" in released);
  const placed = measured(released.rects);
  assert.deepEqual(measured(draggedRects(press, document, shown, travel, measured)), placed, "途中と、離した後が同じ");
  const { dx, dy } = released.move;
  for (const id of ids) {
    const [was, now] = [boxOf(document, id), boxOf(placed, id)];
    assert.deepEqual([now.x, now.y], [was.x + dx, was.y + dy], `${id} は、保存に送る量だけ動く`);
  }
  return { placed, into: newParents(released.rects), moved: [dx, dy], guides: travel.guides };
}

test("違うモードの画面へ動かして大きさが変わっても、つかんだ要素はカーソルの下に残る。大きさが変わらなければ、カーソルと同じだけ動く", () => {
  for (const [kind, elements] of Object.entries(KINDS)) {
    for (const [name, sizes] of Object.entries(SIZES)) {
      for (const [mode, other] of [["light", "dark"], ["dark", "light"]] as const) {
        const document = sample({ from: screen(0, 390, mode, ["item"]), to: screen(500, 390, other, []), ...elements, item: { ...elements.item!, x: 100, y: 200 } }, ["from", "to"], sizes);
        const { width, height } = boxOf(document, "item");
        for (const share of [0.05, 0.5, 0.95]) {
          const from: [number, number] = [100 + Math.floor(width * share), 200 + Math.floor(height * share)];
          const kept: Kept = new Map();
          for (let x = 506; x < 700; x += 11) {
            const { placed, into, moved } = dragged(document, ["item"], from, [x, 107], kept);
            const now = boxOf(placed, "item");
            const how = `${kind}が${name}（${mode} から ${other}）、つかむ所 ${share}、離す所 ${x}: ${JSON.stringify(now)}`;
            assert.deepEqual(into, { item: "to" }, how);
            assert.ok(now.x - 4 <= x && x <= now.x + now.width + 4 && now.y - 4 <= 107 && 107 <= now.y + now.height + 4, how);
            if (name === "変わらない") assert.ok(Math.abs(moved[0]! - (x - from[0])) <= 4 && Math.abs(moved[1]! - (107 - from[1])) <= 4, how);
          }
        }
      }
    }
  }
});

test("一緒に選んだ要素は、つかんだ要素の大きさが変わっても、並びを保って動く", () => {
  const document = sample({ from: screen(0, 390, "light", ["item", "mark"]), to: screen(500, 390, "dark", []), item: { ...words(), x: 100, y: 200 }, mark: element(110, 260, 40, 20, rectangle()) }, ["from", "to"], [32, 14]);
  const { placed, into } = dragged(document, ["item", "mark"], [280, 210], [600, 210]);
  const [item, mark] = [boxOf(placed, "item"), boxOf(placed, "mark")];
  assert.deepEqual([into, item.width, mark.x - item.x, mark.y - item.y], [{ item: "to", mark: "to" }, 84, 10, 60]);
});

test("一緒に選んだ要素が、1 つずつ順に違うモードの画面へ入っても、途中に見えている所と、離した後の所が同じ", () => {
  const document = sample(
    {
      from: screen(0, 390, "light", ["far", "item", "mark"]),
      to: screen(500, 390, "dark", ["edge"]),
      edge: element(20, 400, 184, 20, rectangle()),
      far: element(100, 100, 20, 20, rectangle()),
      item: { ...words(), x: 100, y: 240 },
      mark: element(100, 300, 40, 20, rectangle()),
    },
    ["from", "to"],
    [32, 14],
  );
  const kept: Kept = new Map();
  const entering = [15, 80].map((y) => dragged(document, ["mark", "item", "far"], [110, 310], [632, y], kept).into);
  assert.deepEqual(entering, [{ mark: "to", item: "", far: "" }, { mark: "to", item: "to", far: "" }]);
});

test("違うモードの自動配置へ動かした要素は、カーソルと同じだけ動かして、並びに入れる", () => {
  const list = element(500, 0, 390, 600, { frame: { mode: "dark", layout: layout("vertical", [100, 10, 10, 10], 10) }, children: [] });
  const document = sample({ from: screen(0, 390, "light", ["item"]), list, item: { ...words(), x: 100, y: 200 } }, ["from", "list"], [32, 14]);
  const press = dragTo<Press>(pressAt("select", { x: 280, y: 210 }, pieces(document), ["item"], false, undefined, 1), { x: 600, y: 307 }, 1);
  const released = release(press, 1, document, pieces(document), after(document));
  assert.ok("move" in released);
  assert.deepEqual([released.move.dx, released.move.dy, newParents(released.rects)], [320, 97, { item: "list" }]);
  const { x, y, width } = boxOf(after(document)(released.rects), "item");
  assert.deepEqual([x, y, width], [510, 100, 84]);
});

test("動かした要素の端は、移した先の大きさで、ほかの要素の端に合わせる", () => {
  for (const [name, sizes] of Object.entries(SIZES)) {
    const document = sample({ from: screen(0, 390, "light", ["item"]), to: screen(500, 390, "dark", ["mark"]), item: { ...words(), x: 100, y: 200 }, mark: element(20, 300, 300, 50, rectangle()) }, ["from", "to"], sizes);
    const width = sizes[1] * 6;
    const { placed, guides } = dragged(document, ["item"], [110, 210], [820 - width + 10 + 3, 210]);
    const item = boxOf(placed, "item");
    assert.deepEqual([item.width, item.x + item.width, guides.map(({ x }) => x)], [width, 820, [820]], name);
  }
});

test("X と Y の欄、揃える、等間隔で、違うモードの所へ出て見えなくなる要素は、位置を変えずに、見える所まで外へ出す", () => {
  const document = sample(
    {
      outer: screen(0, 400, "light", ["inner"]),
      inner: element(100, 0, 200, 600, { frame: { mode: "dark" }, children: ["item"] }),
      item: { ...words("あいうえお"), x: -20, y: 20 },
      edge: element(-90, 700, 400, 20, rectangle()),
      left: element(-200, 700, 20, 20, rectangle()),
      right: element(200, 700, 20, 20, rectangle()),
    },
    ["outer", "edge", "left", "right"],
    [10, 40],
  );
  assert.equal(boxOf(document, "item").width, 200);
  const [gone, seen] = [{ x: -90, y: 20, width: 50, height: 14 }, { x: -40, y: 20, width: 50, height: 14 }];
  const moves: [string, Rects, string, typeof gone][] = [
    ["X の欄", positioned(document, "page", { item: { x: -190 } }, engine), "", gone],
    ["X の欄で、少しでも見える所", positioned(document, "page", { item: { x: -140 } }, engine), "outer", seen],
    ["揃える", arranged(document, pieces(document), ["item", "edge"], { axis: "x", to: "start" }, engine), "", gone],
    ["等間隔", arranged(document, pieces(document), ["left", "item", "right"], { axis: "x", to: "even" }, engine), "", gone],
  ];
  for (const [name, rects, into, box] of moves) assert.deepEqual([newParents(rects), boxOf(after(document)(rects), "item")], [{ item: into }, box], name);

  const tall = sample({ outer: screen(0, 400, "light", ["inner"]), inner: element(0, 100, 400, 300, { frame: { mode: "dark" }, children: ["item"] }), item: { ...words("あいうえお"), x: 20, y: -20 } }, ["outer"], [10, 40]);
  const up = positioned(tall, "page", { item: { y: -125 } }, engine);
  assert.deepEqual([newParents(up), boxOf(after(tall)(up), "item")], [{ item: "" }, { x: 20, y: -25, width: 50, height: 14 }], "Y の欄");
});

test("右か中央に揃えるか、等間隔にして、違うモードの親へ出た要素は、大きさの差だけずれ、もう一度押すと揃う", () => {
  const document = sample(
    { outer: screen(0, 400, "light", ["inner"]), inner: element(100, 0, 200, 600, { frame: { mode: "dark" }, children: ["item"] }), item: { ...words("あいうえお"), x: 60, y: 20 }, edge: element(500, 700, 20, 20, rectangle()), left: element(-200, 700, 20, 20, rectangle()), right: element(255, 700, 20, 20, rectangle()) },
    ["outer", "edge", "left", "right"],
    [10, 40],
  );
  for (const [to, others, first, second] of [["end", ["edge"], [320, 370], [470, 520]], ["center", ["edge"], [240, 290], [270, 320]], ["even", ["left", "right"], [-62.5, -12.5], [12.5, 62.5]]] as const) {
    const arrange = (now: LaidOut) => after(now)(arranged(now, pieces(now), ["item", ...others], { axis: "x", to }, engine));
    const sides = (now: LaidOut) => [boxOf(now, "item").x, boxOf(now, "item").x + boxOf(now, "item").width];
    const once = arrange(document);
    assert.deepEqual([sides(once), sides(arrange(once))], [first, second], to);
  }
});

test("ドラッグで図形に入るかは、移す前の大きさで決める", () => {
  for (const [name, sizes, into] of [["移す前が図形より大きい", [32, 14], "to"], ["移す前が図形より小さい", [14, 32], "shape"]] as const) {
    const document = sample({ from: screen(0, 390, "light", ["item"]), to: screen(500, 390, "dark", ["shape"]), shape: element(50, 100, 150, 50, rectangle()), item: { ...words(), x: 100, y: 200 } }, ["from", "to"], sizes);
    assert.deepEqual(dragged(document, ["item"], [110, 205], [600, 120]).into, { item: into }, name);
  }
});

test("違うモードの所へ移した要素が、移した先の大きさでは見えなければ、さらに外へ出す。角を引いて出たときと、動かしたフレームの中の要素も同じにする", () => {
  const outer = (mode: string, children: string[]) => screen(0, 400, mode, children);
  const pair = { ...words("あい"), x: -20, y: -50, width: 80 };
  pair.text!.autoWidth = false;
  const narrowed = sample({ outer: outer("light", ["inner"]), inner: element(100, 0, 200, 600, { frame: { mode: "dark" }, children: ["item"] }), item: pair }, ["outer"], [10, 40]);
  const pulled = dragTo<Press>(pressAt("select", { x: 160, y: 8 }, pieces(narrowed), ["item"], false, { id: "item", corner: "se" }, 1), { x: 95, y: 8 }, 1);
  const released = release(pulled, 1, narrowed, pieces(narrowed), after(narrowed));
  assert.ok("resize" in released);
  assert.deepEqual([newParents(released.resize), boxOf(after(narrowed)(released.resize), "item")], [{ item: "" }, { x: 80, y: -50, width: 15, height: 28 }], "角を引く");

  const carried = sample({ outer: outer("dark", ["panel"]), panel: element(100, 100, 200, 200, { frame: { mode: "" }, children: ["item"] }), item: { ...words("あいうえお"), x: -150, y: 20 } }, ["outer"], [10, 40]);
  const rects = positioned(carried, "page", { panel: { x: 500 } }, engine);
  assert.deepEqual([newParents(rects), boxOf(after(carried)(rects), "item")], [{ panel: "", item: "" }, { x: 350, y: 120, width: 50, height: 14 }], "動かしたフレームの中");

  const deep = sample(
    {
      outer: screen(0, 800, "light", ["middle"]),
      middle: element(300, 0, 200, 600, { frame: { mode: "" }, children: ["inner"] }),
      inner: element(20, 0, 180, 600, { frame: { mode: "dark" }, children: ["item"] }),
      item: { ...words("あいうえお"), x: 0, y: 20 },
    },
    ["outer"],
    [10, 40],
  );
  const out = positioned(deep, "page", { item: { x: -110 } }, engine);
  assert.deepEqual([newParents(out), boxOf(after(deep)(out), "item")], [{ item: "outer" }, { x: 210, y: 20, width: 50, height: 14 }], "見える所のうち、一番内側へ出す");
});

test("レイヤーの一覧で違うモードの画面へ移した要素は、移した先の大きさで見えなければ、中へ寄せる", () => {
  for (const [kind, elements] of Object.entries(KINDS)) {
    for (const [name, sizes, by] of [["小さくなる", [40, 10], { item: { x: 150, y: 0 } }], ["変わらない", [40, 40], { item: { x: 0, y: 0 } }]] as const) {
      const document = sample({ from: screen(-100, 400, "light", ["item"]), to: screen(300, 400, "dark", []), ...elements, item: { ...elements.item!, x: 250, y: 20 } }, ["from", "to"], sizes);
      const page = document.pages![0]!;
      assert.deepEqual(shiftsInto(document, page, pieces(document), ["item"], { parent: "to" }, engine), by, `${kind}が${name}`);
    }
  }
});

test("一覧から落とした部品は、入る先の大きさで、入る先を決め、中心をカーソルに合わせる", () => {
  for (const [name, sizes, parent] of [["長方形より大きく出る", [14, 32], "to"], ["長方形より小さく出る", [32, 14], "shape"]] as const) {
    const document = sample({ to: screen(500, 390, "dark", ["shape"]), shape: element(5, 105, 150, 50, rectangle()) }, ["to"], sizes);
    const page = document.pages![0]!;
    const drawn = droppedInstance(document, page, "part", { x: 580, y: 130 }, pieces(document), engine);
    const { x, y, width, height } = boxOf(laidOut(withDrawn(document, page, { ...drawn, id: "new" }), engine), "new");
    assert.deepEqual([drawn.parent, width, Math.abs(x + width / 2 - 580) <= 0.5, Math.abs(y + height / 2 - 130) <= 0.5], [parent, sizes[1] * 6, true, true], name);
  }
});

test("登録した原本は、原本を置くページのモードの大きさで、すき間を空ける", () => {
  const document = sample({ night: screen(0, 390, "dark", ["item"]), beside: screen(540, 390, "", []), item: { ...group(["inner"]), x: 40, y: 20 }, inner: words("お知らせ") }, ["night", "beside"], [32, 14]);
  assert.deepEqual([boxOf(document, "item").width, besideGroup(document, document.pages![0]!, "item", engine)], [56, { x: 970, y: 20 }]);
  document.elements!.beside!.x = 398 + 32 + 128 + 40;
  assert.deepEqual(besideGroup(document, document.pages![0]!, "item", engine), { x: 430, y: 20 }, "ちょうど入る");
});
