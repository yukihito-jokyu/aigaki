import assert from "node:assert/strict";
import { test } from "node:test";
import { everyKind } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import { fillAll, lengthAll, lengthOf, nameOf, sectionsOf } from "./sections.ts";

const choose = (...ids: string[]) => {
  const document = everyKind();
  document.elements!.screen!.name = "一覧";
  document.elements!.screen!.frame!.fill = { direct: { r: 1, g: 2, b: 3, a: 4 } };
  const page = document.pages![0]!;
  return chosenOf(document, page, piecesOf(document, page), ids);
};
const shown = (...ids: string[]) => sectionsOf(choose(...ids)).map(({ title, lengths }) => [title, ...lengths].join(" "));

const PLACE = "位置とサイズ x y width height";

test("1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す", () => {
  assert.deepEqual(shown("screen"), ["位置 x y", "画面の大きさ width height", "背景"]);
  assert.deepEqual(shown("shape"), [PLACE, "塗り"]);
  assert.deepEqual(shown("label"), [PLACE]);
  assert.deepEqual(shown("photo"), [PLACE]);
  assert.deepEqual(shown("button"), ["位置 x y"]);
  assert.deepEqual(shown("group"), ["位置 x y"]);
});

test("複数を選ぶと、すべてに当てはまる設定だけを出す", () => {
  assert.deepEqual(shown("shape", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("screen", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("shape", "photo"), [PLACE]);
  assert.deepEqual(shown("shape", "label"), [PLACE]);
  assert.deepEqual(shown("shape", "button"), ["位置 x y"]);
});

test("グループの位置は、枠の左上を親の座標で出す。変えると、枠の左上がその値になる", () => {
  const [group, shape] = choose("group", "shape");
  group!.x = 100.1;
  group!.offset = { x: 0.2, y: -7 };
  assert.deepEqual([lengthOf(group!, "x"), lengthOf(group!, "y"), lengthOf(shape!, "x"), lengthOf(shape!, "width")], [100.3, -7, 10, 50]);
  assert.deepEqual(lengthAll([group!, shape!], "x", 0.3), { group: { x: 0.1 }, shape: { x: 0.3 } });
  assert.deepEqual(lengthAll([shape!], "width", 20), { shape: { width: 20 } });

  const [placed] = choose("group");
  assert.deepEqual([lengthOf(placed!, "x"), lengthOf(placed!, "y")], [110, 10]);
});

test("名前は、1 個を選んだときだけ出す", () => {
  assert.equal(nameOf(choose("screen")), "一覧");
  assert.equal(nameOf(choose("screen", "front")), undefined);
});

test("まとめて色を変えても、それぞれの透明度を残す", () => {
  assert.deepEqual(fillAll(choose("screen", "front"), "#0a6c96"), {
    screen: { fill: { r: 10, g: 108, b: 150, a: 4 } },
    front: { fill: { r: 10, g: 108, b: 150, a: 255 } },
  });
});
