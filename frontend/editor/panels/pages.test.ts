import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { allowed, clickOpens, dragOn, dragTo, openChanged, openPage, pressPage, shownPage, withShownPage } from "./pages.ts";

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

test("ページを追加か複製するか、別のページへ移ったら、そのページが出る前に選択を外し、その後に届いた画像も、途中のページの原本も選ばない。確定できないか、ページを替えられなければ、前の選択に戻し、描いている途中の線も続けられる", () => {
  const editor = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(editor.match(/.*(?:\baddPage\b|\bcleared\b|const select\b|const (?:open|turn)\b|\b(?:open|openPage|placedOn|turn|turnPage)\(|\bonOpen=|\b(?:create|duplicate)Page\(|\bopenChanged\(|\bsetSelected\(\[\]\)).*/g)?.map((line) => line.trim()), [
    "if (placed) setWorking((now) => placedOn(now, spot, placed, selected));",
    "const turn = (id: string, show: (before: string[]) => void, added?: Promise<void>) => {",
    "const cleared: string[] = [];",
    "const select = (next: (now: string[]) => string[]) => setWorking((now) => ({ ...now, selected: next(now.selected) }));",
    "if (id !== page?.id) select(() => cleared);",
    "Promise.all([added, edits.turnPage().then(() => show(id === page?.id ? selected : cleared))]).catch(() => select(selectionBefore(cleared, selected)));",
    "const open = (id: string, added?: Promise<void>) => turn(id, () => setOpened((opened) => openPage(opened, id)), added);",
    "setOpened((opened) => openPage(opened, id));",
    "setWorking((now) => placedOn({ page: id, selected: now.selected }, { page: id }, ids, before));",
    "turn(id, show);",
    "const addPage = (create: (revision: QueuedRevision, id: string) => Promise<number>) => {",
    "open(id, change((revision) => create(revision, id)));",
    "setSelected([]);",
    "setSelected([]);",
    "edits.whenShown(next.revision, () => setOpened((now) => openChanged(now, next.changed ?? [])));",
    "onOpen={open}",
    "onAdd={() => addPage((revision, id) => createPage(fileId, revision, id))}",
    "onDuplicate={(original) => addPage((revision, id) => duplicatePage(fileId, revision, original, id))}",
  ], "次のページが出るまでの間の操作が、前のページの要素を変える。直し方: EditorScreen.tsx で、ページを替える操作は、どれも turn を通し、押したときに選択だけを空にし、断られたら selectionBefore で戻す。返事の後に選ぶものは placedOn に、始めたときの選択を渡す。setSelected を使うと、断られた後に、ペンで描いている途中の線を続けられない");
});

test("出しているページを削除すると前に見ていたページを出し、取り消すと削除したページに戻る", () => {
  assert.deepEqual(follow([["a", "b", "c"], "b", "c", ["a", "b"], ["a"], ["a", "b"], ["a", "b", "c"]]), ["a", "b", "c", "b", "a", "b", "c"]);
});

test("前に見ていたページがなければ、先頭のページを出し、並べ替えても変えない", () => {
  assert.deepEqual(follow([["a", "b", "c"], ["b", "c"], ["c", "b"], ["a", "c", "b"]]), ["a", "b", "b", "a"]);
});

const afterStep = (opened: string[], changed: string[], order: string[]) => shownPage(openChanged(opened, changed), inOrder(order))?.id;

test("取り消しで、出していないページの中身だけが変わると、そのページを出す", () => {
  assert.equal(afterStep(["b", "a"], ["a"], ["a", "b", "c"]), "a");
  assert.equal(afterStep(["b", "a"], ["c"], ["a", "b", "c"]), "c");
});

test("取り消しで、出しているページの中身も変わると、切り替えない", () => {
  assert.equal(afterStep(["b", "a"], ["b"], ["a", "b", "c"]), "b");
  assert.equal(afterStep(["b", "a"], ["a", "b", "c"], ["a", "b", "c"]), "b");
});

test("取り消しで、出していない複数のページが変わると、最後に見ていたページを出し、どれも見ていなければ、一覧で上のページを出す", () => {
  assert.equal(afterStep(["d", "b", "a"], ["a", "b", "c"], ["a", "b", "c", "d"]), "b");
  assert.equal(afterStep(["d"], ["b", "c"], ["a", "b", "c", "d"]), "b");
});

test("取り消しで、どのページの中身も変わらないと、切り替えない", () => {
  assert.equal(afterStep(["b", "a"], [], ["b", "a", "c"]), "b");
});

test("取り消しで、出しているページがなくなると、中身が変わったページか、前に見ていたページを出す", () => {
  assert.equal(afterStep(["d", "b", "a"], [], ["a", "b", "c"]), "b");
  assert.equal(afterStep(["d", "b", "a"], ["c"], ["a", "b", "c"]), "c");
  assert.equal(afterStep(["b", "a"], ["c"], ["a", "b"]), "b");
});

test("文書が届く前に続けて取り消しても、最後に中身が変わったページを出す", () => {
  const step = (opened: string[], ...changed: string[][]) => changed.reduce(openChanged, opened);
  assert.equal(shownPage(step(["b", "a"], ["new"], ["b"]), inOrder(["a", "b", "new"]))?.id, "b");
  assert.equal(shownPage(step(["b", "a"], ["a"], [], ["b"]), inOrder(["a", "b"]))?.id, "b");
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

test("ドラッグの後のクリックでは切り替えず、押しただけのクリックと、キーボードでは切り替える", () => {
  const [mouse, keyboard] = [1, 0];
  assert.deepEqual([clickOpens(mouse, true), clickOpens(mouse, false), clickOpens(keyboard, true)], [false, true, true]);
});

test("ドラッグの途中でページが増減するか順番が変わると、ドラッグをやめる。名前だけが変わったら続ける", () => {
  const pages = inOrder(["a", "b", "c"]);
  const drag = pressPage(pages, "a", 0);
  for (const ids of [["a", "b"], ["a", "b", "c", "d"], ["b", "a", "c"], ["a", "b", "d"]]) assert.equal(dragOn(drag, inOrder(ids), false), undefined);
  assert.equal(dragOn(drag, pages.map((page) => ({ ...page, name: "別の名前" })), false), drag);
  assert.equal(dragOn(undefined, pages, false), undefined);
});

test("ドラッグの途中でモーダルが出ると、ドラッグをやめる", () => {
  const pages = inOrder(["a", "b"]);
  assert.equal(dragOn(pressPage(pages, "a", 0), pages, true), undefined);
});
