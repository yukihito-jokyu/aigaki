import assert from "node:assert/strict";
import { test } from "node:test";
import type { Element, Vertex } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { corner, element, everyKind, layout } from "../tools/sample.ts";
import { type Chosen, chosenOf, piecesOf } from "../tools/selection.ts";
import { refusalOf, resizeAll, type Side, sizeBy, sizingOf, sizingsOf, textWidthOf, widenText } from "./sizing.ts";
import { MIXED } from "./values.ts";

function chosen(changes: { [id: string]: Partial<Element> }, ...ids: string[]) {
  const document = everyKind();
  const elements = document.elements!;
  elements.screen!.frame!.layout = layout("vertical", [0, 0, 0, 0], 0);
  elements.screen!.children = [...elements.screen!.children!, "card", "plain", "label"];
  elements.group!.children = ["inside"];
  elements.inside = element(0, 0, 5, 5, { frame: { mode: "" } });
  elements.card = element(0, 0, 10, 10, { frame: { mode: "", layout: layout("horizontal", [0, 0, 0, 0], 0) } });
  elements.plain = element(0, 0, 10, 10, { frame: { mode: "" } });
  for (const [id, change] of Object.entries(changes)) elements[id] = { ...elements[id]!, ...change };
  const laid = laidOut(document);
  const page = laid.pages![0]!;
  return chosenOf(laid, page, piecesOf(laid, page), ids);
}

test("大きさの決め方は、選んだすべての要素で選べるものだけを出す", () => {
  const options = (side: Side, ...ids: string[]) => sizingsOf(chosen({}, ...ids), side).map(({ name }) => name).join(" ");
  const both = (...ids: string[]) => [options("width", ...ids), options("height", ...ids)];
  assert.deepEqual(both("screen"), ["固定 内容に合わせる", "固定 内容に合わせる"], "画面");
  assert.deepEqual(both("card"), ["固定 親に合わせる 内容に合わせる", "固定 親に合わせる 内容に合わせる"], "自動配置の中の自動配置");
  for (const id of ["plain", "shape", "circle", "drop", "rising", "star"]) assert.deepEqual(both(id), ["固定 親に合わせる", "固定 親に合わせる"], id);
  assert.deepEqual(both("label"), ["固定 親に合わせる", "固定"]);
  for (const id of ["photo", "group"]) assert.deepEqual(both(id), ["固定", "固定"], id);
  assert.deepEqual(both("inside"), ["固定", "固定"], "自動配置の中のグループの中");
  assert.deepEqual(both("card", "label"), ["固定 親に合わせる", "固定"]);
  assert.deepEqual(both("screen", "shape"), ["固定", "固定"]);
});

test("幅と高さの決め方は、別々に出し、別々に送る", () => {
  const picked = chosen({ card: { widthBy: "fill", heightBy: "hug" }, plain: { widthBy: "fill" } }, "card", "plain");
  assert.deepEqual([sizingOf(picked, "width"), sizingOf(picked, "height")], ["fill", MIXED]);
  assert.deepEqual(sizeBy(picked, "width", ""), { card: { widthBy: "" }, plain: { widthBy: "" } });
  assert.deepEqual(sizeBy(picked, "height", "hug"), { card: { heightBy: "hug" }, plain: { heightBy: "hug" } });
  assert.deepEqual(sizeBy(chosen({}, "label", "shape"), "width", "fill"), { label: { widthBy: "fill", autoWidth: false }, shape: { widthBy: "fill" } }, "文字は折り返す");
});

test("まっすぐなパスの、長さが 0 の向きは、親に合わせず、欄に数を入れても 0 のままにする", () => {
  const { path } = everyKind().elements!.straight!;
  const lying = (...points: Vertex[]) => chosen({ straight: { path: { ...path!, points } } }, "drop", "straight");
  const names = (chosen: Chosen[], side: Side) => sizingsOf(chosen, side).map(({ name }) => name).join(" ");
  const across = lying(corner(0, 0), corner(40, 0));
  assert.deepEqual([names(across, "width"), names(across, "height")], ["固定 親に合わせる", "固定"]);
  assert.deepEqual([resizeAll(across, "width", 90), resizeAll(across, "height", 90)], [
    { drop: { width: 90, widthBy: "" }, straight: { width: 90, widthBy: "" } },
    { drop: { height: 90, heightBy: "" }, straight: {} },
  ]);
  const down = lying(corner(0, 0), corner(0, 40));
  assert.deepEqual([names(down, "width"), names(down, "height")], ["固定", "固定 親に合わせる"]);
  assert.deepEqual([resizeAll(down, "width", 90), resizeAll(down, "height", 90)], [
    { drop: { width: 90, widthBy: "" }, straight: {} },
    { drop: { height: 90, heightBy: "" }, straight: { height: 90, heightBy: "" } },
  ]);
});

test("大きさの欄に数を入れたら、いまと同じ数でも、入れた向きを固定にする", () => {
  const picked = chosen({ card: { width: 30, height: 0, widthBy: "hug", heightBy: "hug" }, plain: { width: 40 } }, "card", "plain");
  assert.deepEqual(resizeAll(picked, "width", 50), { card: { width: 50, widthBy: "" }, plain: { width: 50, widthBy: "" } }, "画面にまだ「固定」と出ていても、送っている途中の決め方を固定に変える");
  assert.deepEqual(resizeAll(picked, "height", 0), { card: { height: 0, heightBy: "" }, plain: { height: 0, heightBy: "" } }, "いまと同じ高さ");
});

test("画像の幅か高さを変えると、もう一方も元の画像の比で変える", () => {
  const picked = chosen({}, "photo", "card");
  assert.deepEqual(resizeAll(picked, "width", 20), { photo: { width: 20, height: 20, widthBy: "" }, card: { width: 20, widthBy: "" } });
  assert.deepEqual(resizeAll(picked, "height", 30), { photo: { width: 30, height: 30, heightBy: "" }, card: { height: 30, heightBy: "" } });
});

test("文字の幅は、自動、固定、親に合わせるの 1 つを出し、ほかを選ぶと外す", () => {
  const picked = chosen({ label: { widthBy: "fill" } }, "label");
  const [plain] = chosen({}, "label");
  const auto = { ...plain!, text: { ...plain!.text!, autoWidth: true } };
  assert.deepEqual([picked[0]!, plain!, auto].map(textWidthOf), ["fill", "fixed", "auto"]);
  for (const label of [picked[0]!, plain!])
    assert.deepEqual(["auto", "fixed", "fill"].map((to) => widenText([label], to).label), [
      { autoWidth: true, widthBy: "" },
      { autoWidth: false, widthBy: "" },
      { autoWidth: false, widthBy: "fill" },
    ]);
});

test("大きさが決まらない組は、題を変えずに、親と子の名前と、幅か高さかを示して知らせる", () => {
  const document = everyKind();
  document.elements!.screen!.name = "カード";
  document.elements!.shape!.name = "仕切り";
  const failure = { title: "削除できませんでした", reason: "ほかの理由" };
  const refusal = (side: string, child = "shape") => refusalOf(failure, new Error("断られた", { cause: { parent: "screen", child, side } }), document);
  const explained = (side: string, child = "「仕切り」") => ({
    title: "削除できませんでした",
    reason: `「カード」の${side}は「内容に合わせる」、その中の${child}の${side}は「親に合わせる」なので、大きさが決まりません。どちらかの${side}を「固定」にしてください。`,
  });
  assert.deepEqual([refusal("width"), refusal("height")], [explained("幅"), explained("高さ")]);
  assert.deepEqual(refusal("width", "まだない要素"), explained("幅", "貼り付ける要素"));
  for (const cause of ["locked", "unknown", undefined, null, {}]) assert.equal(refusalOf(failure, new Error("", { cause }), document), failure, String(cause));
});
