import assert from "node:assert/strict";
import { test } from "node:test";
import { notTaken, sized, spotAt, spotOfTool } from "./pictures.ts";
import { element, everyKind, picture } from "./sample.ts";
import { piecesOf } from "./selection.ts";

const document = everyKind();
document.elements!.screen!.children!.push("inner");
document.elements!.inner = element(20, 120, 60, 40, { frame: { mode: "" } });
document.elements!.sealed = element(0, 500, 100, 100, { locked: true, frame: { mode: "" } });
const page = document.pages![0]!;
page.children!.push("sealed");
const pieces = piecesOf(document, page);

test("落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く", () => {
  const at = (x: number, y: number) => spotAt(document, page, pieces, { x, y });
  assert.deepEqual(at(150, 180), { page: "page", parent: "screen", x: 50, y: 80 });
  assert.deepEqual(at(120, 120), { page: "page", parent: "screen", x: 20, y: 20 }, "長方形の上");
  assert.deepEqual(at(130, 230), { page: "page", parent: "inner", x: 10, y: 10 }, "フレームの中のフレーム");
  assert.deepEqual(at(115, 205), { page: "page", parent: "screen", x: 15, y: 105 }, "共通部品の上");
  assert.deepEqual(at(420, 120), { page: "page", x: 420, y: 120 }, "フレームの外の長方形の上");
  assert.deepEqual(at(50, 550), { page: "page", x: 50, y: 550 }, "ロック中のフレームの上");
  assert.deepEqual(at(-9, 0), { page: "page", x: -9, y: 0 });
});

test("画像のツールは、1 個だけ選んだフレームの中央に置き、そうでなければ見えている範囲の中央に置く", () => {
  const spot = (...selected: string[]) => spotOfTool(document, page, pieces, selected, { x: -5, y: 7 });
  const middle = { page: "page", x: -5, y: 7 };
  assert.deepEqual(spot("inner"), { page: "page", parent: "inner", x: 30, y: 20 });
  assert.deepEqual(spot("inner", "ない"), { page: "page", parent: "inner", x: 30, y: 20 });
  for (const others of [[], ["inner", "screen"], ["shape"], ["button"], ["sealed"], ["ない"]]) assert.deepEqual(spot(...others), middle, others.join());
  assert.deepEqual(spotOfTool(document, page, pieces, [], { x: 150, y: 180 }), { page: "page", parent: "screen", x: 50, y: 80 });
});

test("画像の幅か高さを決めると、もう一方を元の画像の比に合わせる。ほかの要素では変えない", () => {
  const photo = element(0, 0, 0, 999, { image: picture(300, 400) });
  assert.deepEqual(sized(photo, "width", 90), { width: 90, height: 120 });
  assert.deepEqual(sized(photo, "height", 100), { width: 75, height: 100 });
  assert.deepEqual(sized(photo, "height", 1), { width: 0.75, height: 1 });
  assert.deepEqual(sized(photo, "width", 1), { width: 1, height: 1.33 });
  assert.deepEqual(sized(element(0, 0, 10, 10), "width", 90), { width: 90 });
});

test("取り込めないファイルは、名前と理由を 1 行ずつ出す", () => {
  const refused = ["type", "broken", "large", "unreadable"].map((reason) => ({ file: `${reason}.pdf`, reason }));
  assert.deepEqual(notTaken(refused).reason.split("\n"), [
    "「type.pdf」は、PNG でも JPEG でもありません。",
    "「broken.pdf」は、途中で切れているか、壊れています。",
    "「large.pdf」は、1 億画素を超えています。",
    "「unreadable.pdf」を読み込めませんでした。",
  ]);
});
