import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, openPage, shownPage, withShownPage } from "./pages.ts";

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
