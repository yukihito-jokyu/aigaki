import assert from "node:assert/strict";
import { test } from "node:test";
import { everyKind } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import { fillAll, nameOf, pictureOf, sectionsOf } from "./sections.ts";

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
});

test("複数を選ぶと、すべてに当てはまる設定だけを出す", () => {
  assert.deepEqual(shown("shape", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("screen", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("shape", "photo"), [PLACE]);
  assert.deepEqual(shown("shape", "label"), [PLACE]);
  assert.deepEqual(shown("shape", "button"), ["位置 x y"]);
});

test("名前は、1 個を選んだときだけ出す", () => {
  assert.equal(nameOf(choose("screen")), "一覧");
  assert.equal(nameOf(choose("screen", "front")), undefined);
});

test("画像の名前と元の大きさは、画像を 1 個だけ選んだときに出す", () => {
  assert.deepEqual(pictureOf(choose("photo")), { asset: "photo", type: "png", file: "写真.png", width: 100, height: 100 });
  assert.equal(pictureOf(choose("shape")), undefined);
  assert.equal(pictureOf(choose("photo", "shape")), undefined);
});

test("まとめて色を変えても、それぞれの透明度を残す", () => {
  assert.deepEqual(fillAll(choose("screen", "front"), "#0a6c96"), {
    screen: { fill: { r: 10, g: 108, b: 150, a: 4 } },
    front: { fill: { r: 10, g: 108, b: 150, a: 255 } },
  });
});
