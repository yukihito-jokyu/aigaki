import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, clickOpens, deletingOn, dragHeld, dragOn, dragTo, openPage, pressPage, scrollStep, shownPage, withShownPage } from "./pages.ts";

const inOrder = (ids: string[]) => ids.map((id) => ({ id, name: "", mode: "", children: null }));

const follow = (steps: (string | string[])[]) => {
  let opened: string[] = [];
  let order: string[] = [];
  return steps.map((step) => {
    if (typeof step === "string") opened = openPage(opened, step);
    else order = step;
    const pages = inOrder(order);
    opened = withShownPage(opened, pages);
    return shownPage(opened, pages)?.id;
  });
};

test("ファイルを開くと先頭のページを出し、選ぶとそのページに変わる", () => {
  assert.deepEqual(follow([[], ["a", "b", "c"], "c", "a", "b"]), [undefined, "a", "c", "a", "b"]);
});

test("ページを並べ替えても、出しているページは変わらない", () => {
  assert.deepEqual(follow([["a", "b", "c"], ["b", "a", "c"], ["b", "c", "a"], "c", ["c", "b", "a"]]), ["a", "a", "a", "c", "c"]);
});

test("追加したページは、文書に入ったときから出し、取り消すと前に見ていたページに戻り、やり直すとまた出す", () => {
  assert.deepEqual(follow([["a", "b", "c"], "b", "new", ["a", "b", "c", "new"], ["a", "b", "c"], ["a", "b", "c", "new"]]), ["a", "b", "b", "new", "b", "new"]);
});

test("出しているページを削除すると前に見ていたページを出し、取り消すと削除したページに戻る", () => {
  assert.deepEqual(follow([["a", "b", "c"], "b", "c", ["a", "b"], ["a"], ["a", "b"], ["a", "b", "c"]]), ["a", "b", "c", "b", "a", "b", "c"]);
});

test("前に見ていたページがなければ、先頭のページを出し、並べ替えても変えない", () => {
  assert.deepEqual(follow([["a", "b", "c"], ["b", "c"], ["c", "b"], ["a", "c", "b"]]), ["a", "b", "b", "a"]);
});

test("端のページはその向きに移せず、1 ページだけなら削除できない", () => {
  const three = inOrder(["a", "b", "c"]);
  assert.deepEqual(
    ["a", "b", "c"].map((id) => allowed(three, id)),
    [
      { up: false, down: true, remove: true },
      { up: true, down: true, remove: true },
      { up: true, down: false, remove: true },
    ],
  );
  assert.deepEqual(allowed(inOrder(["a"]), "a"), { up: false, down: false, remove: false });
});

test("削除の確認は、いまのページの名前を出し、ページが消えると閉じ、最後の 1 ページになったことを知る", () => {
  const pages = inOrder(["a", "b"]);
  const renamed = pages.map((page) => ({ ...page, name: `${page.id} の新しい名前` }));

  assert.deepEqual(deletingOn(pages, "b"), { name: "", last: false });
  assert.deepEqual(deletingOn(renamed, "b"), { name: "b の新しい名前", last: false });
  assert.deepEqual(deletingOn(renamed.slice(1), "b"), { name: "b の新しい名前", last: true });
  assert.deepEqual([deletingOn(pages.slice(0, 1), "b"), deletingOn(pages, undefined), deletingOn([], "b")], [undefined, undefined, undefined]);
});

const ROWS = [
  { top: 0, bottom: 32 },
  { top: 34, bottom: 98 },
  { top: 100, bottom: 132 },
];

const dropped = (id: string, y: number, ids = ["a", "b", "c"]) => {
  const pages = inOrder(ids);
  const drag = pressPage(pages, id, 1000);
  return dragTo(drag, ROWS.slice(0, ids.length), y + 300, 300).drop;
};

test("ページを、カーソルに一番近い行の境目へ、1 回で移す", () => {
  assert.deepEqual(dropped("c", 60), { by: -1, line: 32 });
  assert.deepEqual(dropped("a", 70), { by: 1, line: 98 });
  assert.deepEqual(dropped("a", 120), { by: 2, line: 132 });
  assert.deepEqual(dropped("c", 10), { by: -2, line: 0 });
});

test("一覧より上で離すと先頭へ、下で離すと末尾へ移す", () => {
  assert.deepEqual(dropped("b", -500), { by: -1, line: 0 });
  assert.deepEqual(dropped("b", 900), { by: 1, line: 132 });
});

test("自分のすぐ上と下、1 ページだけのときは、移す先がない", () => {
  assert.deepEqual([dropped("b", 40), dropped("b", 80)], [undefined, undefined]);
  assert.deepEqual([dropped("a", -500), dropped("c", 900)], [undefined, undefined]);
  assert.deepEqual([dropped("a", -500, ["a"]), dropped("a", 900, ["a"])], [undefined, undefined]);
});

test("4 ポイント動くまではドラッグにせず、動いた後は、押した所に戻ってもドラッグのままにする", () => {
  const pressed = pressPage(inOrder(["a", "b", "c"]), "a", 14);
  const near = dragTo(pressed, ROWS, 17.9, 0);
  const far = dragTo(near, ROWS, 18, 0);
  assert.deepEqual([near.moved, far.moved, dragTo(pressed, ROWS, 10, 0).moved, dragTo(far, ROWS, 14, 0).moved], [false, true, true, true]);
  assert.equal(dragTo(pressPage(inOrder(["a", "b", "c"]), "a", 65), ROWS, 67, 0).drop, undefined);
});

test("押したまま一覧だけが動いても、ドラッグにしない。ドラッグの後は、動いた一覧の中で入る場所を決める", () => {
  const pressed = pressPage(inOrder(["a", "b", "c"]), "a", 16);
  const scrolled = dragTo(pressed, ROWS, 17, -100);
  assert.deepEqual([scrolled.moved, scrolled.drop], [false, undefined]);
  assert.deepEqual(dragTo(scrolled, ROWS, 20, -100).drop, { by: 2, line: 132 });
});

test("左のボタンを押していない移動では、ドラッグをやめる。右のボタンも一緒に押していても続ける", () => {
  const drag = pressPage(inOrder(["a", "b"]), "a", 0);
  assert.deepEqual([0, 1, 2, 3].map((buttons) => dragHeld(drag, buttons)), [undefined, drag, undefined, drag]);
});

test("ドラッグの後のクリックでは切り替えず、押しただけのクリックと、キーボードでは切り替える", () => {
  const [mouse, keyboard] = [1, 0];
  assert.deepEqual([clickOpens(mouse, true), clickOpens(mouse, false), clickOpens(keyboard, true)], [false, true, true]);
});

test("ドラッグの途中でページが増減するか順番が変わると、ドラッグをやめる。名前だけが変わったら続ける", () => {
  const pages = inOrder(["a", "b", "c"]);
  const drag = pressPage(pages, "a", 0);
  for (const ids of [["a", "b"], ["a", "b", "c", "d"], ["b", "a", "c"], ["a", "b", "d"]]) assert.equal(dragOn(drag, inOrder(ids)), undefined);
  assert.equal(dragOn(drag, pages.map((page) => ({ ...page, name: "別の名前" }))), drag);
  assert.equal(dragOn(undefined, pages), undefined);
});

test("ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない", () => {
  const list = { top: 100, bottom: 500 };
  assert.deepEqual(
    [-50, 100, 130, 132, 300, 468, 470, 500, 900].map((y) => scrollStep(list, y)),
    [-8, -8, -1, 0, 0, 0, 1, 8, 8],
  );
});
