import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents } from "../../render/document.ts";
import { color, element, everyKind, file, rectangle } from "./sample.ts";
import { chosenOf, elementAt, enclosed, outermost, outlinesOf, piecesOf, resizable, targetsOf } from "./selection.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const at = (document: Contents, x: number, y: number) => elementAt(pieces(document), { x, y });
const inside = (document: Contents, x: number, y: number, width: number, height: number) =>
  enclosed(pieces(document), { x, y, width, height });
const outlines = (document: Contents, ...ids: string[]) => outlinesOf(document, pieces(document), ids, true);

test("押した所で一番手前にある要素を選ぶ。フレームの中の要素も、どの種類でも選べる", () => {
  const document = everyKind();
  assert.deepEqual(
    [at(document, 120, 120), at(document, 220, 115), at(document, 260, 260), at(document, 180, 210), at(document, 105, 105), at(document, 420, 120)],
    ["shape", "label", "photo", "button", "screen", "front"],
  );
  assert.deepEqual([at(document, 100, 100), at(document, 299.9, 299.9), at(document, 300, 200), at(document, 99.9, 200)], ["screen", "photo", undefined, undefined]);
});

test("重なった要素は、手前を選ぶ", () => {
  const document = file({ back: element(0, 0, 100, 100, rectangle()), front: element(50, 50, 100, 100, rectangle()) }, ["back", "front"]);
  assert.deepEqual([at(document, 10, 10), at(document, 60, 60), at(document, 149, 149)], ["back", "front", "front"]);
});

test("非表示の要素と、自分か祖先がロック中の要素は選べず、後ろの要素を選ぶ", () => {
  for (const state of [{ hidden: true }, { locked: true }]) {
    const document = everyKind();
    document.elements!.shape = { ...document.elements!.shape!, ...state };
    document.elements!.group = { ...document.elements!.group!, ...state };
    assert.deepEqual([at(document, 120, 120), at(document, 220, 115)], ["screen", "screen"], JSON.stringify(state));

    document.elements!.screen = { ...document.elements!.screen!, ...state };
    assert.deepEqual([at(document, 105, 105), at(document, 260, 260)], [undefined, undefined], JSON.stringify(state));
    assert.deepEqual(inside(document, 0, 0, 1000, 1000), ["front"], JSON.stringify(state));
  }
});

test("親のフレームに切り取られた部分は選べない", () => {
  const document = everyKind();
  assert.deepEqual([at(document, 299, 260), at(document, 301, 260), at(document, 260, 320)], ["photo", undefined, undefined]);
});

test("角丸の外側は選べない。塗りのない要素は、輪郭の内側で選べる", () => {
  const document = file(
    {
      round: element(0, 0, 100, 40, rectangle(999)),
      empty: element(200, 0, 100, 40, { rectangle: { cornerRadius: { direct: 0 } } }),
    },
    ["round", "empty"],
  );
  assert.deepEqual([at(document, 2, 2), at(document, 98, 38), at(document, 20, 1), at(document, 1, 20)], [undefined, undefined, "round", "round"]);
  assert.equal(at(document, 250, 20), "empty");
});

test("範囲で選ぶのは、見えている部分がすべて入った要素にする。フレームが入ったら、中の要素は選ばない", () => {
  const document = everyKind();
  assert.deepEqual(inside(document, 90, 90, 100, 100), ["shape"], "フレームは一部だけ");
  assert.deepEqual(inside(document, 90, 90, 75, 75), ["shape"]);
  assert.deepEqual(inside(document, 90, 90, 60, 75), [], "触れただけ");
  assert.deepEqual(inside(document, 240, 240, 60, 60), ["photo"], "切り取られて見えない部分は数えない");
  assert.deepEqual(inside(document, 90, 90, 210, 210), ["screen"]);
  assert.deepEqual(inside(document, 90, 90, 400, 400), ["screen", "front"]);
});

test("見えない要素は、範囲で選ばない", () => {
  const document = file(
    {
      screen: element(0, 0, 100, 100, { frame: { mode: "" }, children: ["outside"] }),
      outside: element(200, 0, 10, 10, rectangle()),
      thin: element(200, 200, 0, 10, rectangle()),
    },
    ["screen", "thin"],
  );
  assert.deepEqual(inside(document, 150, -50, 500, 500), []);
});

test("置いた共通部品は、部品 1 つとして選び、枠は描かれている大きさにする", () => {
  const document = everyKind();
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 80, height: 30, handles: false }]);

  document.elements!.root = element(0, 0, 1, 1, { children: ["caption", "icon"] });
  document.elements!.icon = element(0, 0, 10, 10, { image: {} });
  assert.deepEqual([at(document, 180, 210), at(document, 112, 202), at(document, 150, 210)], ["button", "button", "screen"]);
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 100, height: 25, handles: false }]);
  assert.deepEqual(inside(document, 105, 195, 90, 40), [], "一部だけ入った");
  assert.deepEqual(inside(document, 105, 195, 110, 40), ["button"]);
  assert.equal(resizable(document.elements!.button!), false);
  assert.equal(resizable(document.elements!.label!), true);
});

test("枠の大きさは、位置に小数があっても、文書の値と同じになる", () => {
  const sized = ["screen", "shape", "label", "photo", "front"];
  const lengths = [0, 0.1, 100 / 3, 45.3, 100.1, 390];
  for (const place of [-20.7, 0.1, 10.5, 120, 1234.56]) {
    for (const [i, width] of lengths.entries()) {
      const document = everyKind();
      const height = lengths.at(-1 - i)!;
      for (const id of sized) Object.assign(document.elements![id]!, { x: place, y: place, width, height });
      const texts = (rects: { id: string; width: number; height: number }[]) => rects.map((rect) => `${rect.id} ${rect.width} × ${rect.height}`);
      const label = texts(outlines(document, ...sized, "none"));
      const fields = texts(chosenOf(document, document.pages![0], pieces(document), sized));
      const typed = sized.map((id) => `${id} ${width} × ${height}`);
      assert.deepEqual(
        { label, fields },
        { label: typed, fields: typed },
        `X と Y が ${place} のとき、枠の下は「${label.join("、")}」、右の欄は「${fields.join("、")}」で、文書の値「${width} × ${height}」とそろわない。` +
          "直し方: 枠の下が違うなら、frontend/render/scene.ts の around で、位置どうしを先に引いてから、大きさを足す（rect.x - x + rect.width）。位置に大きさを足してから引くと、計算の誤差が残る。around が正しければ、scene.ts の resolve か selection.ts の outlinesOf が、文書の値を変えている。" +
          "右の欄が違うなら、frontend/editor/tools/selection.ts の chosenOf で、文書の値を計算せずに渡す",
      );
    }
  }
});

test("祖先も選んでいる要素は、祖先だけを対象にする。グループを挟んでも同じにする", () => {
  assert.deepEqual(outermost(pieces(everyKind()), ["label", "front", "screen", "shape"]), ["screen", "front"]);
  assert.deepEqual(outermost(pieces(everyKind()), ["label", "shape"]), ["shape", "label"]);
});

test("文書から消えた要素と、選べなくなった要素は、選んでいないものとする", () => {
  const document = everyKind();
  document.elements!.photo = { ...document.elements!.photo!, hidden: true };
  document.elements!.front = { ...document.elements!.front!, locked: true };
  const ids = (selected: string[]) => chosenOf(document, document.pages![0], pieces(document), selected).map(({ id }) => id);
  assert.deepEqual(ids(["none", "photo", "front", "shape"]), ["shape"]);
});

test("複製と削除の対象には、まだ文書が届いていない複製も入れる。選べなくなった要素は入れない", () => {
  const document = everyKind();
  document.elements!.front = { ...document.elements!.front!, locked: true };
  assert.deepEqual(targetsOf(document, pieces(document), ["shape", "screen", "front", "copy"]), ["screen", "copy"]);
});

test("塗りの欄には、変数とモードを当てはめた、いまの色を出す", () => {
  const filled = (mode: string, fill?: object) => element(0, 0, 10, 10, { frame: { mode, fill } });
  const document = file(
    {
      direct: filled("", { direct: color(1) }),
      light: filled("", { variable: "accent" }),
      dark: { ...filled("dark", { variable: "accent" }), children: ["shape"] },
      shape: element(0, 0, 5, 5, { rectangle: { fill: { variable: "accent" }, cornerRadius: { direct: 0 } } }),
      none: { ...filled(""), children: ["nested"] },
      nested: filled(""),
    },
    ["direct", "light", "dark", "none"],
  );
  const chosen = chosenOf(document, document.pages![0], pieces(document), ["direct", "light", "dark", "shape", "none", "nested"]);
  assert.deepEqual(chosen.map(({ fill }) => fill), [color(1), color(2), color(3), color(3), undefined, undefined]);
  assert.deepEqual(chosen.map(({ screen }) => screen), [true, true, true, false, true, false], "画面として扱うのは、ページの直下のフレームだけ");
});

test("描く一覧を作れない文書では、何も選べない", () => {
  const document = file({ screen: element(0, 0, 10, 10, { frame: { mode: "" }, children: ["screen"] }) }, ["screen"]);
  assert.deepEqual(pieces(document), []);
});
