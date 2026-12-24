import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents } from "../../render/document.ts";
import { areaOf, type Corner, draggedRects, dragTo, handleAt, layered, type Press, pressAt, release, withRects } from "./gestures.ts";
import { element, everyKind, file, rectangle } from "./sample.ts";
import { boxOf, piecesOf, type Point } from "./selection.ts";

type Start = { selected?: string[]; shift?: boolean; zoom?: number; resizable?: string[] };

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const point = ([x, y]: [number, number]): Point => ({ x, y });

function press(document: Contents, from: [number, number], { selected = [], shift = false, zoom = 1, resizable = [] }: Start = {}) {
  const shown = pieces(document);
  return pressAt("select", point(from), shown, selected, shift, handleAt(shown, resizable, point(from), zoom));
}

function drag(document: Contents, from: [number, number], path: [number, number][], start: Start = {}) {
  const { zoom = 1 } = start;
  const pressed = path.reduce<Press>((now, to) => dragTo(now, point(to), zoom), press(document, from, start));
  return release(pressed, zoom, document, pieces(document));
}

test("押して離すと、押した要素だけを選ぶ。何もない所では、選択を外す", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [120, 120], [[120, 120]], { selected: ["front", "shape"] }), { select: ["shape"] });
  assert.deepEqual(drag(document, [120, 120], [[122, 123]], { selected: ["front"] }), { select: ["shape"] });
  assert.deepEqual(drag(document, [350, 50], [[350, 50]], { selected: ["front"] }), { select: [] });
});

test("Shift を押しながら押すか囲むと、いまの選択に足す", () => {
  const document = everyKind();
  const start = { selected: ["front"], shift: true };
  assert.deepEqual(drag(document, [120, 120], [[120, 120]], start), { select: ["front", "shape"] });
  assert.deepEqual(drag(document, [420, 120], [[420, 120]], start), { select: ["front"] });
  assert.deepEqual(drag(document, [90, 90], [[190, 190]], start), { select: ["front", "shape"] });
  assert.deepEqual(drag(document, [90, 90], [[90, 90]], start), { select: ["front"] });
});

test("範囲は、どの向きに囲んでも同じになる", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [90, 90], [[190, 190]]), { select: ["shape"] });
  assert.deepEqual(drag(document, [90, 310], [[500, 90]]), { select: ["screen", "front"] });
  assert.deepEqual(areaOf({ kind: "area", kept: [], moved: true, from: { x: 5, y: 9 }, to: { x: 1, y: 2 } }), { x: 1, y: 2, width: 4, height: 7 });
});

test("選んでいない要素を押したら、押したときに選んで、そのまま動かす", () => {
  const document = everyKind();
  const pressed = press(document, [120, 120], { selected: ["front"] });
  assert.deepEqual(pressed.kind === "move" && pressed.ids, ["shape"]);
  assert.deepEqual(drag(document, [120, 120], [[140, 90]], { selected: ["front"] }), {
    move: { ids: ["shape"], dx: 20, dy: -30 },
    rects: { shape: { x: 30, y: -20 } },
  });
});

test("選んだ要素のどれかを動かすと、親が違う要素も、画面の上で同じだけ動く", () => {
  const document = everyKind();
  const selected = ["shape", "label", "photo", "button", "front"];
  const released = drag(document, [420, 120], [[450, 110]], { selected });
  assert.ok("move" in released);
  assert.deepEqual(released.move, { ids: selected, dx: 30, dy: -10 });

  const before = pieces(document);
  const after = pieces(withRects(document, released.rects));
  for (const id of selected) {
    const [from, to] = [boxOf(before, id)!, boxOf(after, id)!];
    assert.deepEqual([to.x - from.x, to.y - from.y], [30, -10], id);
  }
});

test("親と子を一緒に選んでも、子が二重に動かない", () => {
  const document = everyKind();
  const released = drag(document, [105, 105], [[115, 115]], { selected: ["shape", "screen", "label"] });
  assert.ok("move" in released);
  assert.deepEqual(released.rects, { screen: { x: 110, y: 110 } });
  assert.deepEqual(boxOf(pieces(withRects(document, released.rects)), "shape"), { x: 120, y: 120, width: 50, height: 50 });
});

test("画面の上で 4 ポイント動くまでは動かさない。動き始めたら、4 ポイント以内に戻しても動かす", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [120, 120], [[123, 120]]), { select: ["shape"] });
  assert.ok("move" in drag(document, [120, 120], [[124, 120]]));
  assert.deepEqual(drag(document, [120, 120], [[126, 120]], { zoom: 0.5 }), { select: ["shape"] }, "倍率 50% では、文書の 6 は画面の 3");
  assert.ok("move" in drag(document, [120, 120], [[122, 120]], { zoom: 2 }));
  assert.deepEqual(drag(document, [120, 120], [[150, 120], [121, 120]]), { move: { ids: ["shape"], dx: 1, dy: 0 }, rects: { shape: { x: 11, y: 10 } } });
});

test("途中の移動が届かなくても、ボタンを離した所まで動かす。量は整数にする", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [120.4, 120.4], [[300.1, 120.8]]), { move: { ids: ["shape"], dx: 180, dy: 0 }, rects: { shape: { x: 190, y: 10 } } });
});

test("角のハンドルは、向かい側の角を動かさずに、変わる項目だけを変える", () => {
  const document = everyKind();
  const corners: [Corner, [number, number], object][] = [
    ["nw", [110, 110], { x: 17, y: 5, width: 43, height: 55 }],
    ["ne", [160, 110], { y: 5, width: 57, height: 55 }],
    ["sw", [110, 160], { x: 17, width: 43, height: 45 }],
    ["se", [160, 160], { width: 57, height: 45 }],
  ];
  for (const [corner, [x, y], shape] of corners) {
    assert.deepEqual(handleAt(pieces(document), ["shape"], { x, y }, 1), { id: "shape", corner });
    assert.deepEqual(drag(document, [x, y], [[x + 7, y - 5]], { selected: ["shape", "front"], resizable: ["shape", "front"] }), { resize: { shape } }, corner);
  }
});

test("大きさは 0 で止まり、裏返らない", () => {
  const document = everyKind();
  const start = { selected: ["shape"], resizable: ["shape"] };
  assert.deepEqual(drag(document, [160, 160], [[0, 0]], start), { resize: { shape: { width: 0, height: 0 } } });
  assert.deepEqual(drag(document, [110, 110], [[400, 400]], start), { resize: { shape: { x: 60, y: 60, width: 0, height: 0 } } });
});

test("ハンドルを押せる範囲は、倍率によらず画面の上で同じになる。要素の外側でも押せる", () => {
  const document = everyKind();
  const near = (distance: number, zoom: number) => handleAt(pieces(document), ["shape"], { x: 160 + distance, y: 160 }, zoom)?.corner;
  assert.deepEqual([near(6, 1), near(7, 1), near(12, 0.5), near(13, 0.5), near(3, 2), near(4, 2)], ["se", undefined, "se", undefined, "se", undefined]);
  assert.equal(handleAt(pieces(document), [], { x: 160, y: 160 }, 1), undefined, "ハンドルを出していない要素");
});

test("動かすときも、選べなくなった要素と、祖先も選んでいる要素は送らない", () => {
  for (const state of [{ hidden: true }, { locked: true }]) {
    const document = everyKind();
    document.elements!.shape = { ...document.elements!.shape!, ...state };
    assert.deepEqual(drag(document, [420, 120], [[450, 120]], { selected: ["shape", "photo", "screen", "front"] }), {
      move: { ids: ["screen", "front"], dx: 30, dy: 0 },
      rects: { screen: { x: 130, y: 100 }, front: { x: 430, y: 100 } },
    }, JSON.stringify(state));
    assert.deepEqual(drag(document, [420, 120], [[450, 120]], { selected: ["shape", "front"] }), {
      move: { ids: ["front"], dx: 30, dy: 0 },
      rects: { front: { x: 430, y: 100 } },
    }, JSON.stringify(state));
  }
});


test("確定を待つ間に続けて操作しても、前の操作の仮の値を残す", () => {
  const document = everyKind();
  const wider = layered({ front: { x: 1 } }, { shape: { width: 150 } });
  assert.deepEqual(layered(wider, { shape: { x: 30, y: 10 } }), { front: { x: 1 }, shape: { width: 150, x: 30, y: 10 } });
  assert.deepEqual(layered(wider, { shape: { width: 80 } }), { front: { x: 1 }, shape: { width: 80 } });
  assert.equal(withRects(document, wider).elements!.shape!.width, 150);
});


test("ハンドルを押しただけなら、大きさを変えない", () => {
  assert.deepEqual(drag(everyKind(), [160, 160], [[162, 160]], { selected: ["shape"], resizable: ["shape"] }), { resize: {} });
});

test("フレームのツールでは、要素の上から始めても、離した所までのフレームを置く", () => {
  const document = everyKind();
  const pressed = pressAt("frame", { x: 120, y: 120 }, pieces(document), ["shape"], false);
  const released = (to: Point) => release(dragTo(pressed, to, 1), 1, document, pieces(document));
  assert.deepEqual(released({ x: 320, y: 220 }), { place: { x: 120, y: 120, width: 200, height: 100 } });
  assert.deepEqual(released({ x: 121, y: 121 }), { place: undefined });
});

test("ドラッグの途中で対象がなくなったら、残った要素だけを動かす", () => {
  const document = everyKind();
  const pressed = dragTo(press(document, [420, 120], { selected: ["shape", "front"] }), { x: 430, y: 120 }, 1);
  const later = file({ front: element(400, 100, 50, 50, rectangle()) }, ["front"]);
  assert.deepEqual(draggedRects(pressed, later, pieces(later)), { front: { x: 410, y: 100 } });
  const resizing: Press = { kind: "resize", id: "shape", corner: "se", moved: true, from: { x: 0, y: 0 }, to: { x: 9, y: 9 } };
  assert.deepEqual(draggedRects(resizing, later, pieces(later)), {});
});

test("仮の位置と大きさは、描く文書だけに当て、元の文書を変えない", () => {
  const document = everyKind();
  const shown = withRects(document, { shape: { x: 99 }, gone: { x: 1 } });
  assert.deepEqual([shown.elements!.shape!.x, shown.elements!.shape!.width, document.elements!.shape!.x], [99, 50, 10]);
  assert.equal("gone" in shown.elements!, false);
  assert.equal(withRects(document, { gone: { x: 1 } }), document);
});
