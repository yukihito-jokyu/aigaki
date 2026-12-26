import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { element, everyKind, file, rectangle } from "../tools/sample.ts";
import { chosenOf, menuTargets, piecesOf } from "../tools/selection.ts";
import { type Action, actionsOf, ancestorsOf, dropAt, editable, endsDrag, heightIn, layersOf, lineIn, opening, picked, pulled, rowsOf, sameRows, ungrouped } from "./layers.ts";

const layers = (document: Contents) => layersOf(document, document.pages![0]);
const rows = (document: Contents, ...opened: string[]) => rowsOf(layers(document), new Set(opened));
const list = (document: Contents, ...opened: string[]) => rows(document, ...opened).map(({ id, within }) => " ".repeat(within.length) + id);
const change = (document: Contents, id: string, change: Partial<Element>) => {
  document.elements![id] = { ...document.elements![id]!, ...change };
  return document;
};

const nested = () => {
  const document = everyKind();
  document.elements!.detail = element(500, 0, 100, 100, { frame: { mode: "" }, children: ["inner"] });
  document.elements!.inner = element(0, 0, 0, 0, { group: {}, children: ["dot"] });
  document.elements!.dot = element(0, 0, 5, 5, rectangle());
  document.pages![0]!.children!.push("detail");
  return document;
};

test("一覧は、上ほど手前になる順に並べ、開いた親の中だけを 1 段ずらして出す", () => {
  assert.deepEqual(list(nested()), ["detail", "front", "screen"]);
  assert.deepEqual(list(nested(), "screen", "group"), ["detail", "front", "screen", " button", " photo", " group", "  label", " shape"]);
  assert.deepEqual(list(nested(), "group", "inner"), ["detail", "front", "screen"], "閉じた親の中は、開いていても出さない");
});

test("一覧を開くために、選んだ要素の祖先をすべて求める", () => {
  assert.deepEqual(ancestorsOf(layers(nested()), ["label", "dot", "gone", "front"]), ["screen", "group", "detail", "inner"]);
});

test("一覧で選べる要素は、キャンバスで選べる要素と同じになる", () => {
  for (const id of ["screen", "group", "label", "photo", "button", "shape"]) {
    for (const state of [{}, { hidden: true }, { locked: true }]) {
      const document = change(everyKind(), id, state);
      const page = document.pages![0]!;
      const every = Object.keys(document.elements!);
      const onCanvas = chosenOf(document, page, piecesOf(document, page), every).map(({ id }) => id);
      assert.deepEqual(editable(layers(document), [...every, "gone"]), onCanvas, `${id} ${JSON.stringify(state)}`);
    }
  }
});

test("非表示とロックは、文書が受け付けるものだけを、一覧から戻せる", () => {
  const fixes = (document: Contents, ...ids: string[]) => ids.map((id) => layers(document).get(id)!.fix);
  assert.deepEqual(fixes(change(everyKind(), "group", { hidden: true }), "group", "label"), ["show", undefined]);
  assert.deepEqual(fixes(change(everyKind(), "group", { locked: true }), "group", "label"), ["unlock", undefined]);
  assert.deepEqual(fixes(change(everyKind(), "group", { locked: true, hidden: true }), "group"), ["unlock"]);
  assert.deepEqual(fixes(change(change(everyKind(), "group", { hidden: true }), "label", { hidden: true }), "label"), ["show"], "祖先が非表示");
  for (const state of [{ hidden: true }, { locked: true }]) {
    assert.deepEqual(fixes(change(change(everyKind(), "screen", { locked: true }), "label", state), "label"), [undefined], "祖先がロック中");
  }
});

const ALL = ["screen", "group", "detail", "inner"];

function drop(document: Contents, moving: string[], row: string | undefined, part: number, opened: string[] = ALL) {
  const shown = rows(document, ...opened);
  const at = row === undefined ? shown.length + part : shown.findIndex(({ id }) => id === row) + part;
  const found = dropAt(layers(document), shown, new Set(opened), moving, at);
  return found && { parent: found.parent, before: found.before };
}

test("行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る", () => {
  const document = nested();
  assert.deepEqual(
    [drop(document, ["front"], "photo", 0.4), drop(document, ["front"], "photo", 0.6)],
    [
      { parent: "screen", before: "button" },
      { parent: "screen", before: "photo" },
    ],
  );
  assert.deepEqual(drop(document, ["front"], "button", 0.1), { parent: "screen", before: undefined }, "一番手前");
  for (const [holder, back] of [["detail", undefined], ["group", "photo"]] as const) {
    const parent = holder === "group" ? "screen" : undefined;
    assert.deepEqual(drop(document, ["shape"], holder, 0.1), { parent, before: back }, holder);
    assert.deepEqual(drop(document, ["shape"], holder, 0.5), { parent: holder, before: undefined }, holder);
    assert.deepEqual(drop(document, ["shape"], holder, 0.9, ["screen"]), { parent, before: holder }, `閉じた ${holder}`);
    assert.deepEqual(drop(document, ["shape"], holder, 0.9), { parent: holder, before: undefined }, `開いた ${holder}`);
  }
  assert.deepEqual(drop(document, ["shape"], undefined, 3), { parent: undefined, before: "screen" }, "最後の行より下");
});

test("長方形の中にも、一覧から入れて外へ出せる。中に入れられる種類は、キャンバスと同じにする", () => {
  const document = change(nested(), "shape", { children: ["mark"] });
  document.elements!.mark = element(5, 5, 10, 10, rectangle());
  assert.deepEqual(list(document, "screen", "shape").slice(-3), [" group", " shape", "  mark"], "長方形の子を 1 段ずらす");
  assert.deepEqual(drop(document, ["photo"], "shape", 0.5), { parent: "shape", before: undefined }, "中央");
  assert.deepEqual(drop(document, ["photo"], "shape", 0.9, ["screen", "shape"]), { parent: "shape", before: undefined }, "開いた長方形の下の端");
  assert.deepEqual(drop(document, ["mark"], "shape", 0.1, ["screen", "shape"]), { parent: "screen", before: "group" }, "外へ出す");
  assert.equal(drop(document, ["shape"], "mark", 0.5, ["screen", "shape"]), undefined, "自分の子の中");
  const pieces = piecesOf(document, document.pages![0]);
  for (const id of ["screen", "shape", "label", "photo", "button"]) {
    const entered = drop(document, ["front"], id, 0.4)!.parent === id;
    assert.equal(entered, pieces.find(({ node }) => node.id === id)!.holds, id);
  }
});

test("落とす先は、動かす要素を除いた並びで示す", () => {
  const document = nested();
  assert.deepEqual(drop(document, ["photo", "button"], "group", 0.1), { parent: "screen", before: undefined });
  assert.deepEqual(drop(document, ["photo", "button"], "photo", 0.9), { parent: "screen", before: undefined });
  assert.deepEqual(drop(document, ["screen"], undefined, 0), { parent: undefined, before: "front" });
});

test("落とす所の線と、親の強調は、実際に入る所に出す", () => {
  const document = nested();
  const shown = rows(document, ...ALL);
  const at = (id: string) => shown.findIndex((row) => row.id === id);
  const mark = (id: string, part: number) => {
    const { row, depth, inside } = dropAt(layers(document), shown, new Set(ALL), ["front"], at(id) + part)!;
    return { row, depth, inside };
  };
  assert.deepEqual(mark("label", 0.2), { row: at("label"), depth: 2, inside: false });
  assert.deepEqual(mark("label", 0.8), { row: at("label") + 1, depth: 2, inside: false });
  assert.deepEqual(mark("group", 0.5), { row: at("group"), depth: 2, inside: true });
  assert.deepEqual(mark("group", 0.9), { row: at("group") + 1, depth: 2, inside: false });
});

test("自分の中、子孫の中、ロック中の親の中には落とせない", () => {
  const document = nested();
  assert.equal(drop(document, ["screen"], "screen", 0.5), undefined, "自分の中");
  assert.equal(drop(document, ["front", "screen"], "label", 0.2), undefined, "子孫の中");
  assert.deepEqual(drop(document, ["shape"], "shape", 0.2), { parent: "screen", before: "group" }, "自分の行");
  change(document, "screen", { locked: true });
  assert.equal(drop(document, ["front"], "screen", 0.5), undefined, "ロック中の親");
  assert.equal(drop(document, ["front"], "label", 0.2), undefined, "祖先がロック中");
  assert.deepEqual(drop(document, ["front"], "screen", 0.1), { parent: undefined, before: "detail" }, "ロック中の要素の手前");
});

test("ドラッグの途中で、行の要素、段、選べるかどうかが変わったことを見分ける", () => {
  const before = rows(nested(), ...ALL);
  assert.equal(sameRows(before, rows(change(nested(), "label", { x: 999, name: "後" }), ...ALL)), true);
  assert.equal(sameRows(before, rows(nested(), "screen")), false);
  assert.equal(sameRows(before.slice(0, -1), before), false);
  assert.equal(sameRows(before, rows(change(nested(), "label", { locked: true }), ...ALL)), false);
  const swapped = nested();
  swapped.pages![0]!.children!.reverse();
  assert.equal(sameRows(rows(nested()), rows(swapped)), false);
  const [first, ...others] = before;
  assert.equal(sameRows(before, [{ ...first!, within: ["other"] }, ...others]), false);
});

const actions = (document: Contents, ...ids: string[]) => actionsOf(layers(document), ids).join(" ");

test("メニューには、選んだ要素に効く操作だけを出す", () => {
  const document = nested();
  for (const id of ["screen", "shape"]) {
    assert.equal(actions(document, id), "rename duplicate group forward hide lock delete", id);
  }
  for (const id of ["label", "dot", "inner"]) {
    assert.equal(actions(document, id), `rename duplicate group ${id === "inner" ? "ungroup " : ""}hide lock delete`, id);
  }
  assert.equal(actions(document, "photo"), "rename duplicate group forward backward hide lock delete");
  assert.equal(actions(document, "group"), "rename duplicate group ungroup forward backward hide lock delete");
  assert.equal(actions(document, "button"), "rename duplicate group backward hide lock delete");
  assert.equal(actions(document, "group", "front"), "duplicate group ungroup forward backward hide lock delete");
  assert.equal(actions(document, "photo", "button"), "duplicate group backward hide lock delete", "端に並んだ 2 つ");
  assert.equal(actions(document, "gone"), "");
  assert.equal(actions(document, "gone", "dot"), "rename duplicate group hide lock delete", "もうない要素は数えない");
});

test("祖先と子孫を一緒に選んだときのメニューは、キーの操作と同じく、祖先だけを対象にする", () => {
  const document = nested();
  const targets = (...ids: string[]) => menuTargets(document, piecesOf(document, document.pages![0]), ids);
  assert.deepEqual(targets("screen", "group", "front"), ["screen", "front"]);
  assert.equal(actions(document, ...targets("detail", "inner")), "rename duplicate group backward hide lock delete", "解除できないグループ");
  assert.deepEqual(ungrouped(layers(document), targets("inner", "dot")), ["dot"], "グループと、その中の要素");
  change(document, "photo", { locked: true });
  assert.deepEqual([targets("photo", "front"), targets("photo")], [["front"], ["photo"]]);
});

test("非表示かロック中の要素のメニューには、元に戻す操作だけを出す", () => {
  const only = (state: Partial<Element>): Action[] => actionsOf(layers(change(nested(), "screen", state)), ["screen"]);
  assert.deepEqual([only({ hidden: true }), only({ locked: true }), only({ hidden: true, locked: true })], [["show"], ["unlock"], ["unlock"]]);
  assert.equal(actions(change(nested(), "screen", { locked: true }), "label"), "");
});

test("グループを解除したら、中の要素を選ぶ。一緒に選んでいた要素は残す", () => {
  assert.deepEqual(ungrouped(layers(nested()), ["group", "front", "inner", "gone"]), ["label", "front", "dot", "gone"]);
});

test("選択に選べない要素が残っていても、ドラッグの線と結果は、動く要素だけで決まる", () => {
  for (const state of [{ hidden: true }, { locked: true }]) {
    const document = change(nested(), "photo", state);
    const moving = picked(layers(document), ["photo", "button"], "button", false);
    assert.deepEqual(moving, ["button"]);
    assert.deepEqual(drop(document, moving, "photo", 0.9), { parent: "screen", before: "photo" });
    assert.deepEqual(picked(layers(document), ["photo", "button"], "shape", true), ["button", "shape"]);
    assert.deepEqual(picked(layers(document), ["photo", "button"], "shape", false), ["shape"]);
  }
});

test("落とす所は、カーソルの下の行にし、一覧の外では、見えている端の行にする", () => {
  const box = { top: 100, height: 136 };
  assert.deepEqual([heightIn(box, 0, 151), heightIn(box, 68, 151)], [1.5, 3.5], "カーソルを動かさずに 2 行分スクロールした");
  assert.deepEqual([heightIn(box, 136, 40), heightIn(box, 136, 900)], [4, 8]);
  assert.equal(heightIn({ top: 100, height: 135.6 }, 204, 900), 10, "端数のある高さで下端まで動かした一覧の下は、最後の行より下");
});

test("落とす所の線は、一覧の見えている範囲に出す", () => {
  assert.deepEqual([lineIn(136, 0, 0), lineIn(136, 0, 2), lineIn(136, 40, 1), lineIn(136, 40, 6)], [0, 66, 40, 174]);
});

test("ドラッグの途中は、選んだ要素の親を開かない", () => {
  const opened = new Set(["screen"]);
  assert.equal(opening(opened, ["group"], true), opened);
  assert.deepEqual(opening(opened, ["group"], false), new Set(["screen", "group"]));
});

test("行のドラッグは、画面の上で 4 ポイント動いたら始め、ボタンを押していなければやめる", () => {
  const press = { ids: ["photo"], from: 200, at: 3, moved: false, rows: [] };
  const held = (clientY: number, buttons = 1) => ({ clientY, buttons });
  assert.deepEqual(pulled(press, held(203), 3.1), { ...press, at: 3.1 });
  assert.deepEqual(pulled(press, held(201), 5), { ...press, at: 5 }, "押したまま一覧がスクロールした");
  assert.deepEqual([pulled(press, held(204), 3.2)?.moved, pulled(press, held(196), 2.8)?.moved], [true, true]);
  assert.equal(pulled({ ...press, moved: true }, held(200), 3)?.moved, true, "動き始めた後に戻した");
  assert.deepEqual([pulled({ ...press, moved: true }, held(260, 0), 4), pulled(press, held(260, 2), 4)], [undefined, undefined]);
});

test("ドラッグの終わりのクリックだけを無視し、キーボードで押したときは受ける", () => {
  const mouse = { detail: 1 };
  const keyboard = { detail: 0 };
  assert.deepEqual([endsDrag(true, mouse), endsDrag(true, keyboard), endsDrag(false, mouse), endsDrag(false, keyboard)], [true, false, false, false]);
});

test("一覧を作れない文書でも、画面を止めない", () => {
  const document = file({ screen: element(0, 0, 10, 10, { frame: { mode: "" }, children: ["screen"] }) }, ["screen"]);
  assert.equal(layers(document).size, 0);
});
