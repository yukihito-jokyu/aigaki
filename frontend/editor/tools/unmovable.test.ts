import assert from "node:assert/strict";
import { test } from "node:test";
import type { Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { element, file, layout, rectangle } from "./sample.ts";
import { piecesOf } from "./selection.ts";
import { arrangedInVain, fading, labelAt, reasonFor } from "./unmovable.ts";

const flow = (children: string[], more: Partial<Element> = {}) => ({ frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children, ...more });

const lists = (change: { [id: string]: Partial<Element> } = {}) => {
  const elements = {
    outer: element(0, 0, 400, 600, flow(["list", "card"], { name: "画面" })),
    list: element(0, 0, 300, 200, flow(["one", "two"], { name: "一覧" })),
    one: element(0, 0, 100, 40, rectangle()),
    two: element(0, 0, 100, 40, rectangle()),
    card: element(0, 0, 300, 200, { frame: { mode: "" }, children: ["inside", "group"], name: "カード" }),
    inside: element(20, 20, 40, 40, rectangle()),
    group: element(100, 20, 0, 0, { group: {}, children: ["dot"] }),
    dot: element(0, 0, 40, 40, rectangle()),
    free: element(500, 0, 40, 40, rectangle()),
  };
  const document = laidOut(file(Object.fromEntries(Object.entries(elements).map(([id, row]) => [id, { ...row, ...change[id] }])), ["outer", "free"]));
  return [document, piecesOf(document, document.pages![0])] as const;
};

test("動かせない理由には、すぐ外の自動配置のフレームの名前と、そのフレームに並んだ要素の枠を使う", () => {
  const [document, pieces] = lists();
  assert.deepEqual(reasonFor(document, pieces, ["one"]), { frame: "list", name: "一覧", box: { x: 20, y: 20, width: 100, height: 40 } });
  assert.deepEqual(reasonFor(document, pieces, ["one", "two"]), { frame: "list", name: "一覧", box: { x: 20, y: 20, width: 100, height: 90 } });
  assert.deepEqual(reasonFor(document, pieces, ["list"]), { frame: "outer", name: "画面", box: { x: 10, y: 10, width: 300, height: 200 } }, "二重の自動配置の、内側のフレーム");
  assert.deepEqual(reasonFor(document, pieces, ["one", "card"])?.box, { x: 20, y: 20, width: 100, height: 40 }, "ほかのフレームに並んだ要素は囲まない");
  assert.deepEqual(reasonFor(document, pieces, ["card", "one"])?.frame, "outer", "先に渡した要素の理由を出す");
});

test("理由を出した後に、並ばなくなった要素、見えないか選べない要素、消えた要素には、理由を出さない", () => {
  const reason = (ids: string[], change?: { [id: string]: Partial<Element> }) => reasonFor(...lists(change), ids)?.frame;
  assert.equal(reason([]), undefined);
  assert.equal(reason(["one"], { list: { frame: { mode: "" } } }), undefined, "自動配置を外した");
  assert.equal(reason(["one"], { list: { children: ["two"] }, card: { children: ["inside", "group", "one"] } }), undefined, "別のフレームへ移した");
  assert.equal(reason(["gone"]), undefined, "消えた");
  assert.equal(reason(["gone", "one"]), "list", "一緒に選んだ要素が消えた");
  for (const change of [{ hidden: true }, { locked: true }]) {
    assert.equal(reason(["one"], { one: change }), undefined, `要素: ${Object.keys(change)}`);
    assert.equal(reason(["one"], { list: change }), undefined, `フレーム: ${Object.keys(change)}`);
  }
});

test("揃えるか等間隔にしても動かなかった、並んだ要素を伝える。動く要素は伝えない", () => {
  const [document, pieces] = lists();
  assert.deepEqual(arrangedInVain(document, pieces, ["one", "two"]), ["one", "two"]);
  assert.deepEqual(arrangedInVain(document, pieces, ["one", "inside", "free"]), ["one"]);
  assert.deepEqual(arrangedInVain(document, pieces, ["card", "one"]), ["one", "card"], "奥の要素を先に伝える");
  assert.deepEqual(arrangedInVain(document, pieces, ["inside", "dot", "free"]), [], "並んだフレームの中の、並んでいない要素");
  assert.deepEqual(arrangedInVain(document, pieces, ["list", "one"]), ["list"], "祖先も選んでいる要素");
});

const canvas = { width: 900, height: 700 };
const label = { width: 400, height: 44 };

test("理由は、要素の上に出す。入らなければ、下、右、左の順に、キャンバスに収まって要素に重ならない所へ出す", () => {
  const at = (left: number, top: number, width: number, height: number) => labelAt({ left, top, width, height }, label, canvas);
  assert.deepEqual(at(300, 300, 200, 40), { left: 200, top: 248 }, "上");
  assert.deepEqual(at(300, 68, 200, 40), { left: 200, top: 16 }, "上にちょうど入る");
  assert.deepEqual(at(300, 67, 200, 40), { left: 200, top: 151 }, "下。大きさの数字を避ける");
  assert.deepEqual(at(100, 40, 200, 600), { left: 308, top: 318 }, "右");
  assert.deepEqual(at(100, 40, 200, 530), { left: 308, top: 283 }, "下に入れると、右下の表示の欄に重なる");
  assert.deepEqual(at(600, 40, 200, 600), { left: 192, top: 318 }, "左");
  assert.deepEqual(at(0, 300, 40, 40), { left: 16, top: 248 }, "左の端");
  assert.deepEqual(at(860, 300, 40, 40), { left: 484, top: 248 }, "右の端");
});

test("要素がキャンバスより大きいか、外にあっても、理由はキャンバスの中に収める", () => {
  for (const [name, left, top, width, height] of [
    ["全体より大きい", -500, -500, 3000, 3000],
    ["上の外", 300, -900, 200, 40],
    ["下の外", 300, 1900, 200, 40],
    ["左の外", -900, 300, 200, 40],
    ["右の外", 1900, 300, 200, 40],
  ] as const) {
    for (const size of [canvas, { width: 432, height: 300 }]) {
      const at = labelAt({ left, top, width, height }, label, size);
      assert.ok(at.left >= 16 && at.top >= 16 && at.left + label.width <= size.width - 16 && at.top + label.height <= size.height - 56, `${name} ${size.width}: ${JSON.stringify(at)}`);
    }
  }
});

test("理由は、カーソルを最後に動かしてから 6 秒で消す。重ねているか、ボタンに移っている間は消さない", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let held = false;
  let closed = 0;
  const { wait, stop } = fading(() => held, () => closed++);
  t.mock.timers.tick(5999);
  assert.equal(closed, 0);
  wait();
  t.mock.timers.tick(5999);
  assert.equal(closed, 0, "カーソルを動かした");
  held = true;
  t.mock.timers.tick(20000);
  assert.equal(closed, 0, "重ねている");
  held = false;
  t.mock.timers.tick(6000);
  assert.equal(closed, 1, "離れた");
  t.mock.timers.tick(20000);
  assert.equal(closed, 1);

  fading(() => false, () => closed++).stop();
  t.mock.timers.tick(20000);
  assert.equal(closed, 1, "先に消した");
  stop();
});
