import assert from "node:assert/strict";
import { test } from "node:test";
import { corner, everyKind } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import type { Face } from "./faces.ts";
import { addPaint, familyAll, fillAll, lengthAll, nameOf, paintsOf, removePaint, sectionsOf, strokeAll, valueOf, widenAll } from "./sections.ts";

const choose = (...ids: string[]) => {
  const document = everyKind();
  document.elements!.screen!.name = "一覧";
  document.elements!.screen!.frame!.fill = { direct: { r: 1, g: 2, b: 3, a: 4 } };
  const page = document.pages![0]!;
  return chosenOf(document, page, piecesOf(document, page), ids);
};
const shown = (...ids: string[]) => sectionsOf(choose(...ids)).map(({ title, items, paint, open, removable }) =>
  [title, ...items, ...(paint ? [open ? (removable ? "−" : "") : "＋"] : [])].filter(Boolean).join(" "),
);

const PLACE = "位置とサイズ x y width height";
const color = (r: number) => ({ r, g: 0, b: 0, a: 255 });
const ink = { color: { direct: { r: 29, g: 36, b: 51, a: 255 } }, width: 1 };

test("1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す", () => {
  assert.deepEqual(shown("screen"), ["位置 x y", "画面の大きさ width height", "背景"]);
  assert.deepEqual(shown("shape"), [`${PLACE} cornerRadius opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("circle"), [`${PLACE} opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("falling"), [`${PLACE} opacity`, "線"]);
  assert.deepEqual(shown("star"), [`${PLACE} sides opacity`, "塗り −", "線 −"]);
  assert.deepEqual(shown("drop"), [`${PLACE} opacity`, "塗り −", "線 −"]);
  assert.deepEqual(shown("straight"), [`${PLACE} opacity`, "塗り ＋", "線 −"]);
  assert.deepEqual(shown("label"), ["色", "位置 x y"]);
  assert.deepEqual(shown("photo"), [PLACE]);
  assert.deepEqual(shown("button"), ["位置 x y"]);
  assert.deepEqual(shown("group"), [PLACE]);
});

test("複数を選ぶと、すべてに当てはまる設定だけを出す", () => {
  assert.deepEqual(shown("shape", "front"), [`${PLACE} cornerRadius opacity`, "塗り −", "線 ＋"]);
  assert.deepEqual(shown("shape", "circle", "star", "drop"), [`${PLACE} opacity`, "塗り −", "線 −"]);
  assert.deepEqual(shown("shape", "rising"), [`${PLACE} opacity`, "線"]);
  assert.deepEqual(shown("star", "photo"), [PLACE]);
  assert.deepEqual(shown("screen", "front"), [PLACE, "塗り"]);
  assert.deepEqual(shown("shape", "photo"), [PLACE]);
  assert.deepEqual(shown("shape", "label"), [PLACE]);
  assert.deepEqual(shown("shape", "button"), ["位置 x y"]);
  assert.deepEqual(shown("label", "label"), ["色", "位置 x y"]);
});

test("グループの位置と大きさは、枠の左上と大きさを、親の座標で出す。値を入れると、選んだすべてを、その値にする", () => {
  const [group, shape] = choose("group", "shape");
  assert.deepEqual([group!.x, group!.y, group!.width, group!.height], [110, 10, 60, 20]);
  assert.deepEqual([shape!.x, shape!.width], [10, 50]);
  assert.deepEqual(lengthAll([group!, shape!], "width", 20), { group: { width: 20 }, shape: { width: 20 } });
});

test("まっすぐな横線のパスの高さと、縦線のパスの幅は、欄に値を入れても 0 のままにする", () => {
  const chosen = choose("drop", "straight");
  chosen[1]!.path!.points = [corner(0, 0), corner(40, 0)];
  assert.deepEqual([lengthAll(chosen, "height", 90), lengthAll(chosen, "width", 90)], [{ drop: { height: 90 }, straight: {} }, { drop: { width: 90 }, straight: { width: 90 } }]);
  chosen[1]!.path!.points = [corner(0, 0), corner(0, 40)];
  assert.deepEqual([lengthAll(chosen, "width", 90), lengthAll(chosen, "y", 90)], [{ drop: { width: 90 }, straight: {} }, { drop: { y: 90 }, straight: { y: 90 } }]);
});

test("塗りと線は、付けるまで閉じておき、付けると開く", () => {
  const document = everyKind();
  document.elements!.shape!.rectangle!.fill = undefined;
  document.elements!.circle!.ellipse!.stroke = ink;
  const page = document.pages![0]!;
  const open = (...ids: string[]) => sectionsOf(chosenOf(document, page, piecesOf(document, page), ids)).flatMap(({ paint, open }) => (paint ? [open] : []));
  assert.deepEqual([open("shape"), open("circle"), open("shape", "circle")], [[false, false], [true, true], [true, true]]);
});

test("ペンで点を編集している間は、塗りと線だけを出す", () => {
  assert.deepEqual(paintsOf(choose("drop")).map(({ title }) => title), ["塗り", "線"]);
});

test("欄には、要素の値を出す", () => {
  const [shape, star, line] = choose("shape", "star", "rising");
  assert.deepEqual([valueOf(shape!, "cornerRadius"), valueOf(star!, "sides"), valueOf(line!, "opacity"), valueOf(shape!, "x")], [0, 5, 100, 10]);
});

test("線の色と太さは、線のない図形にも、見える線を付けて入れる", () => {
  const chosen = choose("shape", "star");
  chosen[1]!.stroke!.color.a = 9;
  assert.deepEqual(strokeAll(chosen, "#070000"), {
    shape: { addStroke: ink, strokeColor: color(7) },
    star: { addStroke: ink, strokeColor: { ...color(7), a: 9 } },
  });
  assert.deepEqual(widenAll(chosen, 6), { shape: { addStroke: ink, strokeWidth: 6 }, star: { addStroke: ink, strokeWidth: 6 } });
});

test("「＋」は見える塗りと線を付け、「−」は選んだすべてから外す", () => {
  const chosen = choose("shape", "star");
  assert.deepEqual(addPaint(chosen, "fill").star, { fill: { r: 217, g: 217, b: 217, a: 255 } });
  assert.deepEqual(addPaint(chosen, "stroke"), { shape: { addStroke: ink }, star: { addStroke: ink } });
  assert.deepEqual([removePaint(chosen, "fill"), removePaint(chosen, "stroke")], [
    { shape: { noFill: true }, star: { noFill: true } },
    { shape: { noStroke: true }, star: { noStroke: true } },
  ]);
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
