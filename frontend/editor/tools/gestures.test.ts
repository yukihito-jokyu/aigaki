import assert from "node:assert/strict";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import type { Contents } from "../../render/document.ts";
import { areaOf, type Corner, draggedRects, dragTo, handleAt, layered, type Press, pressAt, release, withRects } from "./gestures.ts";
import { element, everyKind, file, rectangle } from "./sample.ts";
import { outlinesOf, piecesOf, type Point } from "./selection.ts";

type Start = { selected?: string[]; shift?: boolean; zoom?: number; resizable?: string[] };

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const point = ([x, y]: [number, number]): Point => ({ x, y });
const boxOf = (document: Contents, id: string) => {
  const [{ x, y, width, height }] = outlinesOf(document, pieces(document), [id], true);
  return { x, y, width, height };
};
const handle = (document: Contents, resizable: string[], at: Point, zoom = 1) =>
  handleAt(pieces(document), outlinesOf(document, pieces(document), resizable, true), at, zoom);

function press(document: Contents, from: [number, number], { selected = [], shift = false, zoom = 1, resizable = [] }: Start = {}) {
  const shown = pieces(document);
  return pressAt("select", point(from), shown, selected, shift, handle(document, resizable, point(from), zoom));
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

  for (const id of selected) {
    const [from, to] = [boxOf(document, id), boxOf(withRects(document, released.rects), id)];
    assert.deepEqual([to.x - from.x, to.y - from.y], [30, -10], id);
  }
});

test("親と子を一緒に選んでも、子が二重に動かない", () => {
  const document = everyKind();
  const released = drag(document, [105, 105], [[115, 115]], { selected: ["shape", "screen", "label"] });
  assert.ok("move" in released);
  assert.deepEqual(released.rects, { screen: { x: 110, y: 110 } });
  assert.deepEqual(boxOf(withRects(document, released.rects), "shape"), { x: 120, y: 120, width: 50, height: 50 });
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
    assert.deepEqual(handle(document, ["shape"], { x, y }), { id: "shape", corner });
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
  const near = (distance: number, zoom: number) => handle(document, ["shape"], { x: 160 + distance, y: 160 }, zoom)?.corner;
  assert.deepEqual([near(5, 1), near(7, 1), near(11, 0.5), near(13, 0.5), near(2.5, 2), near(4, 2)], ["se", undefined, "se", undefined, "se", undefined]);
  assert.equal(handle(document, [], { x: 160, y: 160 }), undefined, "ハンドルを出していない要素");
});

test("選んだ要素の内側を押すと、小さくても動く。角の外側からは、一番近い角で大きさを変える", () => {
  for (const zoom of [0.1, 0.42, 1, 4]) {
    for (const size of [4, 8, 12, 13, 24, 100]) {
      const side = size / zoom;
      const document = file({ small: element(100, 100, side, side, rectangle()) }, ["small"]);
      const cornerAt = (x: number, y: number) => handle(document, ["small"], { x: 100 + x / zoom, y: 100 + y / zoom }, zoom)?.corner;
      const name = `画面の上で ${size}、倍率 ${zoom}`;
      assert.equal(cornerAt(size / 2, size / 2), undefined, name);
      assert.deepEqual([cornerAt(-1, -1), cornerAt(size + 1, -1), cornerAt(-1, size + 1), cornerAt(size + 1, size + 1)], ["nw", "ne", "sw", "se"], name);
      const inside = [cornerAt(1, 1), cornerAt(size - 1, 1), cornerAt(1, size - 1), cornerAt(size - 1, size - 1)];
      assert.deepEqual(inside, size < 24 ? [undefined, undefined, undefined, undefined] : ["nw", "ne", "sw", "se"], name);
      if (size >= 24) assert.deepEqual([cornerAt(5, 5), cornerAt(size - 5, size - 5), cornerAt(7, 7)], ["nw", "se", undefined], name);
    }
  }
});

test("大きさが 0 の要素は、どの側から押しても、引いた向きへ広げられる", () => {
  for (const [x, y] of [[0, 0], [-3, -3], [3, -3], [-3, 3], [3, 3]] as const) {
    const start = { selected: ["shape"], resizable: ["shape"] };
    const pulled = (width: number, height: number, dx: number, dy: number) =>
      drag(file({ shape: element(100, 100, width, height, rectangle()) }, ["shape"]), [100 + x, 100 + y], [[100 + x + dx, 100 + y + dy]], start);
    const name = `${x}, ${y}`;
    assert.deepEqual(pulled(0, 0, 50, 30), { resize: { shape: { width: 50, height: 30 } } }, name);
    assert.deepEqual(pulled(0, 0, -50, -30), { resize: { shape: { x: 50, width: 50, y: 70, height: 30 } } }, name);
    assert.deepEqual(pulled(0, 80, 50, 0), { resize: { shape: { width: 50, y: 100, height: 80 } } }, name);
  }
});

test("画面の上で幅か高さが 12 以下の要素は、選んだ要素とどう重なっても、内側のどこを押しても動く", () => {
  const fix = "直し方: frontend/editor/tools/gestures.ts の handleAt で、押した所で一番手前の要素と、押した所にある選んだ要素の、幅と高さのまん中の 12 ポイントを、ハンドルの範囲から除く。";
  const pairs = <A, B>(first: readonly A[], second: readonly B[]) => first.flatMap((a) => second.map((b) => [a, b] as const));
  const starts = (length: number, side: number) => [-side - 3, length / 2 - side, 0, length / 2, length + 3];
  const orders = [["other", "small"], ["small", "other"]];

  const zoom = 0.125;
  for (const [[width, height], side] of pairs([[12, 12], [12, 100], [100, 4]] as const, [12, 100])) {
    for (const [[x, y], order] of pairs(pairs(starts(width, side), starts(height, side)), orders)) {
      const document = file(
        {
          small: element(0, 0, width / zoom, height / zoom, rectangle()),
          other: element(x / zoom, y / zoom, side / zoom, side / zoom, rectangle()),
        },
        order,
      );
      for (const [[right, down], selected] of pairs(pairs([0, width / 2, width - 1], [0, height / 2, height - 1]), [["small"], ["other"], ...orders])) {
        const covered = order[1] === "other" && right >= x && right < x + side && down >= y && down < y + side;
        if (covered && !selected.includes("small")) continue;
        const pressed = covered ? "other" : "small";
        const ids = selected.length > 1 ? order : [pressed];
        const released = drag(document, [right / zoom, down / zoom], [[(right + 16) / zoom, (down + 16) / zoom]], { selected, resizable: selected, zoom });
        if ("move" in released && isDeepStrictEqual(released.move, { ids, dx: 16 / zoom, dy: 16 / zoom })) continue;
        assert.fail(
          `(${right}, ${down}) を押して動かすと、${ids} が動かずに ${JSON.stringify(released)} になった。${fix}\n` +
            `場面（画面の上の長さ）: 倍率 ${zoom}、small は (0, 0) に ${width}×${height}、other は (${x}, ${y}) に ${side}×${side}、手前は ${order[1]}、選択は ${selected}`,
        );
      }
    }
  }
});

test("フレームの中や手前にある小さい要素も、まん中の近くを押すと動く", () => {
  const frame = (children: string[]) => ({ frame: { mode: "" }, children });
  const card = element(0, 0, 100, 100, rectangle());
  const scenes: [string, Contents, string][] = [
    ["中の要素に覆われたフレーム", file({ icon: element(94, 94, 12, 12, frame(["card"])), card }, ["icon"]), "icon"],
    ["選んだフレームの角にある子", file({ card: element(0, 0, 100, 100, frame(["icon"])), icon: element(90, 90, 12, 12, rectangle()) }, ["card"]), "card"],
    ["選んだ要素の角に重なる空のフレーム", file({ card, icon: element(90, 90, 12, 12, frame([])) }, ["card", "icon"]), "card"],
    ["選んだ要素の角に重なる円", file({ card, icon: element(90, 90, 12, 12, rectangle(6)) }, ["card", "icon"]), "card"],
  ];
  for (const [name, document, selected] of scenes) {
    const { x, y } = document.elements!.icon!;
    assert.equal(handle(document, [selected], { x: x + 5, y: y + 5 }), undefined, name);
  }
});

test("要素が並ぶか重なっていても、小さい要素の内側でなければ、一番近い角で大きさを変える", () => {
  const document = file(
    {
      left: element(0, 0, 8, 8, rectangle()),
      right: element(12, 0, 8, 8, rectangle()),
      card: element(100, 0, 100, 100, rectangle()),
      large: element(50, 94, 56, 56, rectangle()),
    },
    ["left", "right", "card", "large"],
  );
  assert.deepEqual([handle(document, ["left", "right"], { x: 9, y: 0 }), handle(document, ["left", "right"], { x: 11, y: 0 })], [
    { id: "left", corner: "ne" },
    { id: "right", corner: "nw" },
  ]);
  assert.deepEqual(handle(document, ["card"], { x: 101, y: 99 }), { id: "card", corner: "sw" });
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
