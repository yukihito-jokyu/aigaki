import assert from "node:assert/strict";
import { test } from "node:test";
import { everyKind } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import type { Face } from "./faces.ts";
import { familyAll, fillAll, nameOf, sectionsOf } from "./sections.ts";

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
  assert.deepEqual(shown("label"), ["色", "位置 x y"]);
  assert.deepEqual(shown("photo"), [PLACE]);
  assert.deepEqual(shown("button"), ["位置 x y"]);
});

test("複数を選ぶと、すべてに当てはまる設定だけを出す", () => {
  assert.deepEqual(shown("shape", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("screen", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("shape", "photo"), [PLACE]);
  assert.deepEqual(shown("shape", "label"), [PLACE]);
  assert.deepEqual(shown("shape", "button"), ["位置 x y"]);
  assert.deepEqual(shown("label", "label"), ["色", "位置 x y"]);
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

test("まとめて書体を変えても、それぞれの太さを残す", () => {
  const face = (name: string, family: string, weight: number): Face => ({ name, family, style: "", weight, italic: false });
  const faces = [face("Arial-Bold", "Arial", 0.4), face("Arial", "Arial", 0), face("Helvetica", "Helvetica", 0), face("Helvetica-Bold", "Helvetica", 0.4)];
  const [label] = choose("label");
  const chosen = ["Arial-Bold", "Arial", "Gone"].map((font) => ({ ...label!, id: font, letters: { ...label!.letters!, font } }));
  assert.deepEqual(familyAll(chosen, faces, "Helvetica"), { "Arial-Bold": { font: "Helvetica-Bold" }, Arial: { font: "Helvetica" }, Gone: { font: "Helvetica" } });
  assert.deepEqual(familyAll(chosen.slice(0, 1), [], "HiraginoSans-W6"), { "Arial-Bold": { font: "HiraginoSans-W6" } }, "一覧が届く前");
});
